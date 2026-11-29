import { tjPost, isLive } from './client';
import type { FlightSearchInput, FlightSearchResult, FlightOffer, Segment } from './types';
import flightFixture from '../fixtures/flight-search.json';

// Path INFERRED — verify with Tripjack support before going live.
const SEARCH_PATH = '/fms/v1/air-search-all';

// Simple in-process cache to dedupe Tripjack calls (React strict mode dev double-renders
// + repeated searches eat your rate-limit quota fast). Survives only the Node process.
const CACHE_TTL_MS = 90_000;
const cache = new Map<string, { at: number; result: FlightSearchResult }>();
const inflight = new Map<string, Promise<FlightSearchResult>>();

function cacheKey(input: FlightSearchInput): string {
  return JSON.stringify({
    l: input.legs.map((x) => `${x.fromIATA}>${x.toIATA}@${x.date}`),
    a: input.adults, c: input.children, i: input.infants,
    cb: input.cabin, d: input.directOnly ? 1 : 0,
    pa: (input.preferredAirlines ?? []).sort(),
    ft: input.fareType ?? 'REGULAR',
  });
}

export async function searchFlights(input: FlightSearchInput): Promise<FlightSearchResult> {
  if (!isLive()) return mockResult(input);

  const key = cacheKey(input);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
    return hit.result;
  }
  // Dedupe concurrent identical requests (the strict-mode double render problem)
  const pending = inflight.get(key);
  if (pending) return pending;

  const promise = (async () => {
    const body = {
      searchQuery: {
        cabinClass: input.cabin,
        preferredAirline: (input.preferredAirlines ?? []).map((code) => ({ code })),
        searchModifiers: {
          pfts: [input.fareType ?? 'REGULAR'],
          isDirectFlight: input.directOnly ?? false,
          isConnectingFlight: false,
        },
        routeInfos: input.legs.map((l) => ({
          fromCityOrAirport: { code: l.fromIATA.toUpperCase() },
          toCityOrAirport: { code: l.toIATA.toUpperCase() },
          travelDate: l.date,
        })),
        paxInfo: { ADULT: input.adults, CHILD: input.children, INFANT: input.infants },
      },
    };
    // Search is read-only/idempotent → safe to retry once on a transient gateway 502.
    const raw = await tjPost<any>(SEARCH_PATH, body, { retries: 1 });
    const result = normalise(raw, input);
    cache.set(key, { at: Date.now(), result });
    return result;
  })();
  inflight.set(key, promise);
  try { return await promise; } finally { inflight.delete(key); }
}

/** Fare for the whole party from Tripjack's per-passenger fares. A child pays the adult fare unless the
 *  supplier sent a child fare; an infant fare counts only when the supplier sent one. Rupees in, paise out. */
export function partyFare(
  fd: { ADULT?: { fC?: { TF?: number; BF?: number } }; CHILD?: { fC?: { TF?: number; BF?: number } }; INFANT?: { fC?: { TF?: number; BF?: number } } } | undefined,
  pax: { adults: number; children: number; infants: number },
): { baseFarePaise: number; taxesPaise: number; totalPaise: number; perAdultPaise: number } {
  const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) && x > 0 ? x : 0; };
  const a = { tf: n(fd?.ADULT?.fC?.TF), bf: n(fd?.ADULT?.fC?.BF) };
  const c = fd?.CHILD?.fC?.TF != null ? { tf: n(fd.CHILD.fC.TF), bf: n(fd.CHILD.fC.BF) } : a;
  const i = { tf: n(fd?.INFANT?.fC?.TF), bf: n(fd?.INFANT?.fC?.BF) };
  const adults = Math.max(1, Math.floor(pax.adults) || 1), children = Math.max(0, Math.floor(pax.children) || 0), infants = Math.max(0, Math.floor(pax.infants) || 0);
  const total = Math.round((a.tf * adults + c.tf * children + i.tf * infants) * 100);
  const base = Math.round((a.bf * adults + c.bf * children + i.bf * infants) * 100);
  return { baseFarePaise: base, taxesPaise: total - base, totalPaise: total, perAdultPaise: Math.round(a.tf * 100) };
}

function mockResult(input: FlightSearchInput): FlightSearchResult {
  // Baked fixture with the searched airports at the ends. Fixture city names would be wrong for
  // another route, so only the codes are kept; intermediate stops stay as they are.
  const fx = JSON.parse(JSON.stringify(flightFixture)) as FlightSearchResult;
  const leg = input.legs[0]!;
  fx.offers.forEach((o) => {
    const first = o.segments[0]!, last = o.segments[o.segments.length - 1]!;
    first.departureAirport = { code: leg.fromIATA };
    last.arrivalAirport = { code: leg.toIATA };
    // Fixture fares are per adult: price the whole party the same way as live.
    const f = partyFare({ ADULT: { fC: { TF: o.fare.totalPaise / 100, BF: o.fare.baseFarePaise / 100 } } }, input);
    o.fare = { ...o.fare, ...f, travellers: input.adults + input.children + input.infants };
  });
  fx.source = 'mock';
  fx.searchedAt = new Date().toISOString();
  return fx;
}

function normalise(raw: any, input: FlightSearchInput): FlightSearchResult {
  // Built from a real Tripjack v1 air-search-all response (2026-05).
  // Tripjack's flight-search uses `aI` for airline (note: post-booking docs use `al` — inconsistent across their APIs).
  const offers: FlightOffer[] = [];
  const tripInfos: any[] = raw?.searchResult?.tripInfos?.ONWARD ?? raw?.tripInfos ?? [];
  for (const t of tripInfos) {
    const sis: any[] = t?.sI ?? [];
    const segments: Segment[] = sis.map((s) => ({
      id: String(s.id),
      airlineCode: s?.fD?.aI?.code ?? s?.fD?.al?.code ?? '',
      airlineName: s?.fD?.aI?.name ?? s?.fD?.al?.name ?? '',
      isLcc: !!(s?.fD?.aI?.isLcc ?? s?.fD?.al?.isLcc),
      flightNumber: s?.fD?.fN ?? '',
      equipment: s?.fD?.eT,
      departureAirport: s?.da ?? { code: '' },
      arrivalAirport: s?.aa ?? { code: '' },
      departureAt: s?.dt ?? '',
      arrivalAt: s?.at ?? '',
      durationMin: Number(s?.duration ?? 0),
    }));
    const tp = t?.totalPriceList?.[0];
    const bI = tp?.fd?.ADULT?.bI ?? {};
    const checkInBag = bI?.iB ? String(bI.iB) : undefined;
    const cabinBag = bI?.cB ? String(bI.cB) : undefined;
    const baggage = [checkInBag && `Check-in ${checkInBag}`, cabinBag && `Cabin ${cabinBag}`].filter(Boolean).join(' · ') || undefined;
    const cabin = (tp?.fd?.ADULT?.cc as any) ?? 'ECONOMY';
    const fareId: string = tp?.fareIdentifier ?? 'REGULAR';
    offers.push({
      priceId: tp?.id ?? '',
      segments,
      refundable: /REFUNDABLE/i.test(fareId) || tp?.fd?.ADULT?.rT === 1,
      cabin,
      fareType: fareId,
      baggage,
      // Tripjack prices each passenger type; the offer carries the whole party's fare.
      fare: { ...partyFare(tp?.fd, input), currency: 'INR', travellers: input.adults + input.children + input.infants },
    });
  }
  return { searchedAt: new Date().toISOString(), offers, source: 'live' };
}
