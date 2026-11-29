// AI Trip Architect: builds a complete priced itinerary from the agent's brief. Prices come from
// supplier data where it is available; anything we could only price from the sample bank is reported
// in the warnings and labelled "Sample price" on the review screen. The LLM never invents content:
//
//   1. ROUTE  (LLM #1, suggest-itinerary): order the requested cities + allocate nights.
//   2. FETCH  (code): compose the base trip via the live pipeline (hotels + transfers), then fetch
//      CANDIDATE menus: hotel options per city, activity options per city, and (when flights are
//      switched on) live flight options for the outbound + return legs.
//   3. SELECT (LLM #2): the model sees ONLY the numbered menus and answers with indices. Anything
//      off-menu is discarded during validation.
//   4. ASSEMBLE (code): swap chosen hotels in (and re-quote their transfers), place chosen activities
//      into day slots, attach flights, re-price.
//
// Time budget (route maxDuration 60s): route <= 14s, inventory <= ~20s more, selection must finish by
// 50s, transfer re-quotes by 55s. With no AI (no key, outage, slow or bad answer) the trip still builds
// from the typed city order with default hotels and the cheapest live flights.

import { suggestItinerary, requestedCityCodes, type SuggestedCity } from './suggest-itinerary';
import { findCity } from '@/lib/cities';
import { chat } from './openrouter';
import { splitRooms, sortHotelsForTier, rankActivitiesByNotes } from './plan-helpers';
import { composeItineraryAction } from '@/app/actions/compose-itinerary';
import { searchLiveHotels, anyHotelSupplierLive } from '@/lib/hotels/live';
import { searchAllActivities } from '@/lib/activities/search';
import { forTrip, isLiveActivity } from '@/lib/activities/format';
import { searchFlights, type FlightOffer } from '@gg/tripjack';
import { hotelsForCity, activitiesForCity, cityInfo, airportToHotelTransfer, hotelToAirportTransfer, interCityTransfer } from '@/lib/itinerary/mock-inventory';
import { enrichTransfers } from '@/lib/itinerary/enrich-transfers';
import { isSampleHotel } from '@/lib/itinerary/rooms';
import { airportByIata } from '@/lib/airports';
import { flightsEnabled } from '@/lib/flags';
import type { Activity, CabinClass, FlightLeg, Hotel, IntakeForm, Itinerary, StarRating } from '@/lib/itinerary/types';
import { itineraryNetPaise } from '@/lib/itinerary/price';

export interface ArchitectInput {
  destinationsText: string;
  totalNights: number;
  departureDate: string;        // YYYY-MM-DD
  adults: number;
  children?: number;
  rooms?: number;               // default: one room per two adults
  childAges?: number[];         // one per child, 0-17
  originIATA?: string;          // omit to skip flights
  cabin?: CabinClass;
  budget?: 'standard' | 'premium' | 'luxury';
  notes?: string;
}

export interface ArchitectResult {
  itinerary: Itinerary;
  /** Route overview written by the AI ('' when the AI did not plan the route). */
  summary: string;
  /** System messages (what was left out, what is a sample price). Never AI-written. */
  warnings: string[];
  /** Whether the AI made the route and selection (for the build log). */
  aiUsed: boolean;
}

const CAND_HOTELS = 6;
const CAND_ACTS = 16;
const CAND_FLIGHTS = 5;
const FULL_DAY_MIN = 360;       // same threshold the Hotelbeds adapter uses for "full-day"
const MULTI_DAY_MIN = 960;      // Leamigo converts days at 480 min: 2+ days cannot fit a day slot

const SLOTS = ['morning', 'afternoon', 'evening'] as const;
type Slot = (typeof SLOTS)[number];

// Time of day implied by the product NAME (descriptions are long supplier text that mentions
// "evening" for day tours). Fed to the model as a hint AND enforced at assembly time.
const EVENING_RE = /\b(dinner|dine|night|nightlife|sunset|sundowner|evening|cabaret|moulin|illuminat\w*|after[- ]dark|light show|son et lumi\w*|stargaz\w*|(bar|pub) crawl)\b/i;
const MORNING_RE = /\b(sunrise|dawn|breakfast|early[- ]morning|morning)\b/i;
const AFTERNOON_RE = /\b(lunch|afternoon|high tea|matin[ée]e)\b/i;

function inferSlot(a: Activity): Slot | null {
  const t = a.name;
  if (EVENING_RE.test(t)) return 'evening';
  if (MORNING_RE.test(t)) return 'morning';
  if (AFTERNOON_RE.test(t)) return 'afternoon';
  return null;
}

const withTimeout = <T,>(p: Promise<T>, ms: number): Promise<T> =>
  Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), Math.max(0, ms)))]);

function addDaysIso(iso: string, n: number): string {
  const d = new Date(iso); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10);
}

/** "Paris", "Paris and Zurich", "Paris, Zurich and Rome". */
const listNames = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0] ?? '');

const cheapest = (arr: FlightOffer[] | null | undefined): FlightOffer | undefined =>
  arr?.length ? [...arr].sort((a, b) => a.fare.totalPaise - b.fare.totalPaise)[0] : undefined;

export type ArchitectStage = 'route' | 'inventory' | 'select' | 'compose';
export interface ArchitectProgress { stage: ArchitectStage; detail?: string }

/**
 * No AI (no credit, outage, bad output): keep the agent's cities in the order
 * typed and split the nights evenly, so the trip still builds from live inventory.
 */
export function fallbackRoute(destinationsText: string, totalNights: number): { cities: SuggestedCity[] } {
  const unique = requestedCityCodes(destinationsText).slice(0, Math.max(1, totalNights));
  if (!unique.length) throw new Error("We couldn't recognise those destinations. Try city names like Paris, Dubai or Bali.");
  const base = Math.floor(totalNights / unique.length), extra = totalNights % unique.length;
  return { cities: unique.map((code, i) => ({ cityCode: code, cityName: findCity(code)?.name ?? code, nights: base + (i < extra ? 1 : 0), rationale: 'Your order, nights split evenly.' })) };
}

export async function architectTrip(input: ArchitectInput, onProgress?: (p: ArchitectProgress) => void, signal?: AbortSignal): Promise<ArchitectResult> {
  const t0 = Date.now();
  const warnings: string[] = [];
  const progress = (stage: ArchitectStage, detail?: string) => { try { onProgress?.({ stage, detail }); } catch { /* client gone */ } };
  progress('route');
  const adults = Math.max(1, input.adults);
  const children = Math.max(0, input.children ?? 0);
  const roomList = splitRooms(adults, children, input.rooms, input.childAges);

  // ── 1. ROUTE ──────────────────────────────────────────────────────────────
  let route: { cities: SuggestedCity[]; summary?: string };
  let aiDown = false;
  try {
    route = await suggestItinerary(
      { destinationsText: input.destinationsText, totalNights: input.totalNights, budget: input.budget, travelers: { adults, children }, notes: input.notes },
      { timeoutMs: 10_000, deadline: t0 + 14_000, signal },
    );
  } catch (e: any) {
    signal?.throwIfAborted();
    console.error('[architect] AI route failed — using the typed order', e?.message);
    route = fallbackRoute(input.destinationsText, input.totalNights);
    aiDown = true;
    warnings.push("The AI couldn't plan the route this time, so your cities are kept in the order you typed with nights split evenly. Hotels are our default picks and no activities were added; adjust them in the builder.");
  }
  signal?.throwIfAborted();
  const leftOut = requestedCityCodes(input.destinationsText).filter((c) => !route.cities.some((r) => r.cityCode === c));
  if (leftOut.length) warnings.push(`${listNames(leftOut.map((c) => findCity(c)?.name ?? c))} could not fit in the nights given, so ${leftOut.length > 1 ? 'they were' : 'it was'} left out. Add more nights or build it in the builder.`);
  progress('route', route.cities.map((c) => `${c.cityName} ${c.nights}N`).join(' · '));
  progress('inventory');

  const starRating: StarRating | undefined = input.budget === 'luxury' ? 5 : input.budget === 'premium' ? 4 : undefined;
  const intake: IntakeForm = {
    destinations: route.cities.map((c) => ({
      cityCode: c.cityCode,
      cityName: c.cityName,
      countryCode: cityInfo(c.cityCode)?.countryCode ?? 'FR',
      nights: c.nights,
    })),
    leavingFromCode: input.originIATA ?? '',
    leavingFromName: input.originIATA ? (airportByIata(input.originIATA)?.city ?? input.originIATA) : '',
    nationality: 'IN',
    departureDate: input.departureDate,
    rooms: roomList,
    starRating,
    addTransfers: true,
  };

  // ── 2. BASE + CANDIDATE MENUS (all parallel, individually fail-safe) ─────
  const endDate = addDaysIso(input.departureDate, route.cities.reduce((s, c) => s + c.nights, 0));
  const firstCity = intake.destinations[0]!;
  const lastCity = intake.destinations[intake.destinations.length - 1]!;
  const firstAirport = cityInfo(firstCity.cityCode)?.airportCode;
  const lastAirport = cityInfo(lastCity.cityCode)?.airportCode;
  const flightsOn = flightsEnabled();
  const wantFlights = flightsOn && !!input.originIATA && !!firstAirport && !!lastAirport;
  if (flightsOn && !input.originIATA) warnings.push('No departure city set, so flights were not added. Add them in the builder.');
  const cabin: CabinClass = input.cabin ?? 'ECONOMY';

  // Per-city hotel/activity date windows follow the running night offset.
  let offset = 0;
  const windows = intake.destinations.map((d) => {
    const w = { cityCode: d.cityCode, checkIn: addDaysIso(input.departureDate, offset), checkOut: addDaysIso(input.departureDate, offset + d.nights) };
    offset += d.nights;
    return w;
  });

  // Sample fares are never used: only live offers, cheapest first.
  const liveOffers = async (fromIATA: string, toIATA: string, date: string, preferArrivalOn?: string): Promise<FlightOffer[] | null> => {
    const res = await withTimeout(searchFlights({ legs: [{ fromIATA, toIATA, date }], adults, children, infants: 0, cabin, directOnly: false }), 12_000);
    if (res.source !== 'live') return null;
    const sorted = [...res.offers].sort((a, b) => a.fare.totalPaise - b.fare.totalPaise);
    // Prefer outbound flights that land on Day 1; fall back to all when none do (overnight flights from India are common).
    const sameDay = preferArrivalOn ? sorted.filter((o) => o.segments[o.segments.length - 1]?.arrivalAt?.slice(0, 10) === preferArrivalOn) : [];
    return (sameDay.length ? sameDay : sorted).slice(0, CAND_FLIGHTS);
  };

  const [base, hotelMenus, actMenus, flightsOut, flightsRet] = await Promise.all([
    composeItineraryAction(intake), // existing live pipeline (median hotel + transfers, 9s-capped)
    Promise.all(windows.map(async (w) => {
      try {
        if (anyHotelSupplierLive()) {
          const res = await withTimeout(searchLiveHotels({ cityCode: w.cityCode, checkIn: w.checkIn, checkOut: w.checkOut, rooms: roomList, minStars: starRating, fast: true }), 8_000);
          const mapped = sortHotelsForTier(res.hotels, input.budget).slice(0, CAND_HOTELS);
          if (mapped.length > 0) return mapped;
        }
      } catch { /* fall through to sample */ }
      return hotelsForCity(w.cityCode).slice(0, CAND_HOTELS);
    })),
    Promise.all(windows.map(async (w) => {
      if (aiDown) return [] as Activity[];   // only the AI places activities: skip the supplier calls
      try {
        const res = await withTimeout(searchAllActivities({ cityCode: w.cityCode, fromDate: w.checkIn, toDate: w.checkOut, adults, children, optionsBudgetMs: 12_000 }), 20_000);
        if (res.source === 'live') {
          // The model picks from a short menu: real experiences that fit in a day, no train tickets,
          // untimed products first (the supplier order is cheapest first), notes matches on top.
          const sellable = res.activities.filter((a) => a.supplierCategory !== 'Transportation' && !(a.durationMin >= MULTI_DAY_MIN));
          const ordered = [...sellable.filter((a) => !a.leamigo?.timed), ...sellable.filter((a) => a.leamigo?.timed)];
          const menu = rankActivitiesByNotes(ordered, input.notes).slice(0, CAND_ACTS).map(forTrip);
          if (menu.length > 0) return menu;
        }
      } catch { /* fall through to sample */ }
      return activitiesForCity(w.cityCode).slice(0, CAND_ACTS);
    })),
    (async () => {
      if (!wantFlights) return null;
      try { return await liveOffers(input.originIATA!, firstAirport!, input.departureDate, input.departureDate); }
      catch (e: any) { console.error('[architect] outbound flights', e?.message); return null; }
    })(),
    (async () => {
      if (!wantFlights) return null;
      try { return await liveOffers(lastAirport!, input.originIATA!, endDate); }
      catch (e: any) { console.error('[architect] return flights', e?.message); return null; }
    })(),
  ]);
  signal?.throwIfAborted();

  // Base hotel goes first in each menu so "keep it" is always a valid pick.
  const menus = intake.destinations.map((d, i) => {
    const baseHotel = base.destinations.find((x) => x.cityCode === d.cityCode)?.stay?.hotel;
    const rest = (hotelMenus[i] ?? []).filter((h) => h.id !== baseHotel?.id);
    return { cityCode: d.cityCode, hotels: baseHotel ? [baseHotel, ...rest].slice(0, CAND_HOTELS) : rest, acts: actMenus[i] ?? [] };
  });

  // ── 3. SELECT (LLM sees ONLY numbered menus) ─────────────────────────────
  const fp = (paise: number) => Math.round(paise / 100); // rupees, compact tokens
  const flightRow = (o: FlightOffer, j: number) => {
    const last = o.segments[o.segments.length - 1];
    return { i: j, airline: o.segments[0]?.airlineName, depDate: o.segments[0]?.departureAt?.slice(0, 10), dep: o.segments[0]?.departureAt?.slice(11, 16), arrDate: last?.arrivalAt?.slice(0, 10), arr: last?.arrivalAt?.slice(11, 16), stops: o.segments.length - 1, inr: fp(o.fare.totalPaise) };
  };
  const menuJson = {
    preferences: { budgetTier: input.budget ?? 'standard', adults, children, notes: input.notes ?? '' },
    cities: menus.map((m, i) => ({
      code: m.cityCode,
      nights: intake.destinations[i]!.nights,
      hotels: m.hotels.map((h, j) => ({ i: j, name: h.name, stars: h.stars, inrPerNight: fp(h.pricePerNightPaise), board: h.mealPlan, refundable: h.refundable })),
      activities: m.acts.map((a, j) => ({ i: j, name: a.name, mins: a.durationMin, inr: fp(a.pricePaise), when: inferSlot(a) ?? 'any' })),
    })),
    days: base.days.map((d) => ({ dayNo: d.dayNo, date: d.date, city: d.cityCode, type: d.type })),
    flightsOut: (flightsOut ?? []).map(flightRow),
    flightsRet: (flightsRet ?? []).map(flightRow),
  };

  const SELECT_SYSTEM = `You are a travel product selector for a B2B travel platform. You will receive numbered MENUS of real, live-priced inventory. Your ONLY job is to pick by index. You must not mention, invent, or reference anything that is not in the menus.

Rules:
- Pick exactly one hotel index per city, matching the budget tier (standard = value-for-money; premium = 4-star comfort; luxury = the best available).
- Assign activities to days: use the day list; each day may get at most morning + afternoon OR a single long activity; leave "arrival" days free except optionally an evening pick; leave "departure" days empty; never repeat an activity; total activity spend should fit the budget tier.
- Every activity carries a "when" hint (morning | afternoon | evening | any). RESPECT IT: an activity marked "evening" (dinner cruises, night shows, sunset tours) goes in the "e" slot only — never morning or afternoon. "any" activities can go in any slot.
- If flight menus are provided, pick one outbound index and one return index — sensible timings (avoid pre-6am departures when alternatives exist) balanced against price for the budget tier.
- Respond with ONLY a JSON object, no markdown, no commentary:
{"hotels": {"CITYCODE": index, ...}, "days": [{"d": dayNo, "m": actIndex?, "a": actIndex?, "e": actIndex?}, ...], "out": index?, "ret": index?}
Omit m/a/e keys for empty slots. Omit out/ret if no flight menus. Indices must exist in the menus.`;

  progress('inventory', `${menus.reduce((n, m) => n + m.hotels.length, 0)} hotels · ${menus.reduce((n, m) => n + m.acts.length, 0)} activities${flightsOut?.length ? ` · ${flightsOut.length} flights` : ''}`);
  progress('select');
  let sel: any = null;
  const selDeadline = t0 + 50_000;
  if (!aiDown) {
    if (selDeadline - Date.now() >= 6_000) {
      try {
        const text = await chat({ system: SELECT_SYSTEM, user: JSON.stringify(menuJson), maxTokens: 3000, temperature: 0.2, timeoutMs: 12_000, deadline: selDeadline, signal });
        const start = text.indexOf('{');
        const end = text.lastIndexOf('}');
        if (start !== -1 && end > start) sel = JSON.parse(text.slice(start, end + 1));
      } catch { /* handled below */ }
    }
    signal?.throwIfAborted();
    if (!sel || typeof sel !== 'object') {
      sel = null;
      warnings.push("The AI couldn't choose hotels and activities this time. The default hotels were kept and no activities were added; add them in the builder.");
    }
  }

  progress('compose');
  // ── 4. ASSEMBLE + VALIDATE (off-menu picks are silently dropped) ─────────
  const itinerary: Itinerary = JSON.parse(JSON.stringify(base)); // deep clone; plain JSON data
  const changed = new Set<string>();
  const swapHotel = (cityCode: string, chosen: Hotel) => {
    const dest = itinerary.destinations.find((d) => d.cityCode === cityCode);
    if (!dest?.stay || dest.stay.hotel.id === chosen.id) return;
    dest.stay.hotel = chosen;
    for (const day of itinerary.days) if (day.cityCode === cityCode && day.overnightAtHotelId) day.overnightAtHotelId = chosen.id;
    changed.add(cityCode);
  };

  // A city the base build found no hotel for takes the first one from its menu; otherwise the agent
  // is told, and adds one in the builder. No hotel anywhere means there is no trip to show.
  itinerary.destinations.forEach((dest, i) => {
    if (dest.stay) return;
    const menu = hotelMenus[i] ?? [];
    const hotel = menu.find((h) => !isSampleHotel(h)) ?? menu[0];
    const w = windows[i];
    if (!hotel || !w) { warnings.push(`No hotel could be priced in ${dest.cityName} for these dates. Add one in the builder.`); return; }
    dest.stay = { hotel, checkIn: new Date(`${w.checkIn}T14:00:00Z`).toISOString(), checkOut: new Date(`${w.checkOut}T12:00:00Z`).toISOString() };
    for (const day of itinerary.days) if (day.cityCode === dest.cityCode && day.type !== 'departure') day.overnightAtHotelId = hotel.id;
    changed.add(dest.cityCode);   // its transfers are re-pointed and re-quoted below
  });
  if (!itinerary.destinations.some((d) => d.stay)) {
    throw new Error(`We couldn't find a hotel for these dates in ${itinerary.destinations.map((d) => d.cityName).join(', ')}. Try other dates or build the trip manually.`);
  }
  // Long hops between cities get no made-up car transfer (lib/itinerary/compose.ts drivableBetween).
  for (const d of itinerary.days) {
    if (d.type === 'transit' && !d.inclusions.some((inc) => inc.kind === 'transfer')) {
      warnings.push(`Travel from ${d.fromCityName} to ${d.cityName} isn't included. Add a flight or train before you send the proposal.`);
    }
  }

  // A live hotel beats a sample one: the base pick only falls back to the sample bank when compose timed out.
  for (const m of menus) {
    const cur = itinerary.destinations.find((d) => d.cityCode === m.cityCode)?.stay?.hotel;
    const live = m.hotels.find((h) => !isSampleHotel(h));
    if (cur && isSampleHotel(cur) && live) swapHotel(m.cityCode, live);
  }

  if (sel) {
    // Hotel swaps
    for (const m of menus) {
      const idx = sel.hotels?.[m.cityCode];
      if (typeof idx !== 'number' || !m.hotels[idx]) continue;
      if (isSampleHotel(m.hotels[idx]!) && m.hotels.some((h) => !isSampleHotel(h))) continue;   // never trade a live rate for a sample
      swapHotel(m.cityCode, m.hotels[idx]!);
    }
    // Activities into day slots. The model's slot choice is ADVISORY: the
    // activity's own wording decides where it can go (see inferSlot).
    if (Array.isArray(sel.days)) {
      for (const pick of sel.days) {
        const day = itinerary.days.find((d) => d.dayNo === pick?.d);
        if (!day || day.type === 'departure') continue;
        const menu = menus.find((m) => m.cityCode === day.cityCode);
        if (!menu) continue;
        const used = new Set<string>();
        for (const d2 of itinerary.days) for (const s of SLOTS) if (d2[s]) used.add(d2[s]!.id);

        // Collect this day's valid, non-duplicate picks.
        const wanted: Array<{ asked: Slot; act: Activity }> = [];
        for (const [asked, idx] of [['morning', pick?.m], ['afternoon', pick?.a], ['evening', pick?.e]] as const) {
          if (typeof idx !== 'number' || !menu.acts[idx]) continue;
          const act = menu.acts[idx]!;
          if (used.has(act.id) || wanted.some((w) => w.act.id === act.id)) continue;
          wanted.push({ asked, act });
        }
        // A full-day tour is the day's only activity, never on an arrival day.
        const full = wanted.find((w) => w.act.durationMin >= FULL_DAY_MIN);
        if (full) {
          if (day.type !== 'arrival' && !SLOTS.some((s) => day[s])) day[inferSlot(full.act) ?? 'morning'] = full.act;
          continue;
        }
        // Time-anchored activities claim their slot first so a dinner cruise
        // takes the evening even if the model put something else there.
        wanted.sort((a, b) => (inferSlot(b.act) ? 1 : 0) - (inferSlot(a.act) ? 1 : 0));

        for (const { asked, act } of wanted) {
          const pref = inferSlot(act);
          // Preferred slot → the model's slot → any free slot.
          const order: Slot[] = pref ? [pref, asked, ...SLOTS] : [asked, ...SLOTS];
          const target = order.find((s) => !day[s] && !(day.type === 'arrival' && s !== 'evening'));
          if (!target) continue;
          day[target] = act;
          used.add(act.id);
        }
      }
    }
  }

  // Swapped hotels: the base transfers were quoted to the old hotel. Reset them to placeholders,
  // then re-quote; anything not re-quoted stays a sample price and cannot be booked.
  if (changed.size) {
    for (const day of itinerary.days) {
      day.inclusions = day.inclusions.map((inc) => {
        if (inc.kind !== 'transfer') return inc;
        const hotelName = itinerary.destinations.find((d) => d.cityCode === day.cityCode)?.stay?.hotel.name ?? '';
        if (inc.transfer.kind === 'arrival' && changed.has(day.cityCode)) return { kind: 'transfer' as const, transfer: airportToHotelTransfer(day.cityCode, hotelName) };
        if (inc.transfer.kind === 'departure' && changed.has(day.cityCode)) return { kind: 'transfer' as const, transfer: hotelToAirportTransfer(day.cityCode, hotelName) };
        if (inc.transfer.kind === 'inter-city' && day.fromCityCode && (changed.has(day.cityCode) || changed.has(day.fromCityCode))) return { kind: 'transfer' as const, transfer: interCityTransfer(day.fromCityCode, day.cityCode) };
        return inc;
      });
    }
    const until = Math.min(t0 + 55_000, Date.now() + 5_000);
    if (until - Date.now() >= 2_000) {
      await withTimeout(enrichTransfers(itinerary, { onlyCities: changed, deadline: until }), until - Date.now()).catch(() => { /* placeholders stay */ });
    }
    signal?.throwIfAborted();
  }

  // Flights: the model's pick, else the cheapest live offer.
  if (wantFlights) {
    const toLeg = (o: FlightOffer): FlightLeg => ({
      segments: o.segments.map((s) => ({
        airlineCode: s.airlineCode, airlineName: s.airlineName, flightNumber: s.flightNumber,
        fromIATA: s.departureAirport.code, toIATA: s.arrivalAirport.code,
        departureAt: s.departureAt, arrivalAt: s.arrivalAt,
      })),
      totalPaise: o.fare.totalPaise,   // party total (the adapter multiplies per passenger type)
      cabin,
    });
    const outPick = (typeof sel?.out === 'number' ? flightsOut?.[sel.out] : undefined) ?? cheapest(flightsOut);
    const retPick = (typeof sel?.ret === 'number' ? flightsRet?.[sel.ret] : undefined) ?? cheapest(flightsRet);
    if (outPick) {
      itinerary.flights = { ...toLeg(outPick), return: retPick ? toLeg(retPick) : undefined };
      if (!retPick) warnings.push("The return flight couldn't be priced. Add it in the builder.");
      const lands = outPick.segments[outPick.segments.length - 1]?.arrivalAt?.slice(0, 10);
      if (lands && lands > input.departureDate) warnings.push('The outbound flight lands the day after Day 1. Check the first hotel night.');
    } else {
      warnings.push("Flights couldn't be priced right now, so the trip was built without them. Add flights in the builder.");
    }
  }

  // Say plainly what is only a sample (estimated) price.
  const sampleHotelCities = itinerary.destinations.filter((d) => d.stay && isSampleHotel(d.stay.hotel)).map((d) => d.cityName);
  if (sampleHotelCities.length) warnings.push(`Live hotel rates were not available for ${listNames(sampleHotelCities)}, so a sample price is shown. Replace it in the builder before quoting.`);
  const anySampleActivity = itinerary.days.some((d) => SLOTS.some((s) => d[s] && !isLiveActivity(d[s]!)));
  if (anySampleActivity) warnings.push('Some activities have sample prices (marked below). Replace them with live ones in the builder before quoting.');
  const anySampleTransfer = itinerary.days.some((d) => d.inclusions.some((i) => i.kind === 'transfer' && i.transfer.id.startsWith('tx_')));
  if (anySampleTransfer) warnings.push('Some transfers have sample prices (marked below). Pick live transfers in the builder before quoting.');

  // Re-price with the shared formula (lib/itinerary/price.ts).
  const total = itineraryNetPaise(itinerary);
  itinerary.pricePaise = total;
  itinerary.pricePerAdultPaise = Math.round(total / adults);

  return { itinerary, summary: aiDown ? '' : (route.summary ?? ''), warnings: [...new Set(warnings)], aiUsed: !aiDown && !!sel };
}
