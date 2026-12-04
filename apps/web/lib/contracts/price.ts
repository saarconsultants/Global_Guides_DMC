// Price a stay from an offline contract: every room type × meal plan × transfer the party can book.
// Pure (no database, no network): money in the contract currency (USD), rounded to cents at the end.

import type { Contract, MealPlan } from './schema';
import { MEAL_LABEL } from './schema';

/** Maldives taxes added when a contract's prices exclude them. Source: MIRA rates in force since 2025
 *  (service charge 10%; TGST 17% on price + service charge; green tax per person aged 2+ per night). */
export const MV_TAX = { serviceChargePct: 10, tgstPct: 17, greenTaxResort: 12, greenTaxIsland: 6, greenTaxMinAge: 2 };

export interface StayQuery {
  checkIn: string;              // YYYY-MM-DD
  checkOut: string;
  rooms: Array<{ adults: number; childAges: number[] }>;
  /** Booking date (India time), for booking windows and early-booking offers. */
  today: string;
}

export interface PriceLine { label: string; usd: number }
export interface StayOption {
  roomCode: string; roomName: string; mealPlan: MealPlan; mealLabel: string;
  transfer?: string;
  nights: number;
  totalUsd: number;
  lines: PriceLine[];
  offer?: string;
}
export type StayPrice = { ok: true; options: StayOption[] } | { ok: false; reason: string };

const DAY = 86_400_000;
const toMs = (d: string) => Date.parse(`${d}T00:00:00Z`);
const addDays = (d: string, n: number) => new Date(toMs(d) + n * DAY).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((toMs(b) - toMs(a)) / DAY);
const cents = (x: number) => Math.round(x * 100) / 100;

type Person = { kind: 'adult' } | { kind: 'child'; age: number };

/** Does a room take this party? Children 2+ count; infants (under 2) don't. A child may use a spare adult place. */
export function roomFits(room: Contract['rooms'][number], adults: number, childAges: number[]): boolean {
  const kids = childAges.filter((a) => a >= 2).length;
  return room.occupancy.some((o) => adults <= o.adults && adults + kids <= o.adults + o.children);
}

export function priceStay(c: Contract, q: StayQuery): StayPrice {
  const nights = daysBetween(q.checkIn, q.checkOut);
  if (nights < 1) return { ok: false, reason: 'Check-out must be after check-in.' };
  const lastNight = addDays(q.checkOut, -1);
  if (q.checkIn < c.stayWindow.from || lastNight > c.stayWindow.to) return { ok: false, reason: 'Dates are outside this contract.' };
  if (c.bookingWindow.to && q.today > c.bookingWindow.to) return { ok: false, reason: 'The booking window has closed.' };
  if (c.bookingWindow.from && q.today < c.bookingWindow.from) return { ok: false, reason: 'The booking window has not opened yet.' };
  if (nights < c.minNights) return { ok: false, reason: `Minimum stay is ${c.minNights} nights.` };
  if (c.noCheckIn.includes(q.checkIn)) return { ok: false, reason: 'Check-in is not allowed on that date.' };
  if (c.noCheckOut.includes(q.checkOut)) return { ok: false, reason: 'Check-out is not allowed on that date.' };

  const dates = Array.from({ length: nights }, (_, i) => addDays(q.checkIn, i));
  if (dates.some((d) => c.blackouts.some((b) => d >= b.from && d <= b.to))) return { ok: false, reason: 'These dates are closed for sale at this resort.' };
  const periodOf = (d: string) => c.periods.find((p) => p.ranges.some((r) => d >= r.from && d <= r.to));
  const nightPeriods = dates.map(periodOf);
  if (nightPeriods.some((p) => !p)) return { ok: false, reason: 'Some nights have no rate in this contract.' };
  const pCodes = nightPeriods.map((p) => p!.code);
  const longest = Math.max(...nightPeriods.map((p) => p!.minNights ?? 1));
  if (nights < longest) return { ok: false, reason: `Minimum stay is ${longest} nights for these dates.` };

  const options: StayOption[] = [];
  const plans = [...new Set([...c.rates, ...c.packageRates].map((r) => r.mealPlan).concat(c.mealSupplements.map((s) => s.to)))];
  const transferFits = (t: Contract['transfers'][number], room: string) =>
    (!t.rooms.length || t.rooms.includes(room)) && (!t.checkInFrom || q.checkIn >= t.checkInFrom) && (!t.checkInTo || q.checkIn <= t.checkInTo);
  const reasons = new Set<string>();

  for (const room of c.rooms) {
    if (!q.rooms.every((r) => roomFits(room, r.adults, r.childAges))) { reasons.add('No room type fits this party.'); continue; }
    const fitting = c.transfers.filter((t) => transferFits(t, room.code));
    // A room-specific entry replaces the general one of the same name.
    const own = fitting.filter((t) => t.rooms.length);
    const forRoom = [...own, ...fitting.filter((t) => !t.rooms.length && !own.some((o) => o.name === t.name))];
    const transfers = forRoom.length ? forRoom : c.transfers.length ? null : [undefined];
    if (!transfers) { reasons.add('No transfer is offered for these dates.'); continue; }
    for (const plan of plans) {
      for (const tr of transfers) {
        const r = priceOption(c, q, room, plan, tr, dates, pCodes, nights);
        if ('reason' in r) { reasons.add(r.reason); continue; }
        options.push(r);
      }
    }
  }
  if (!options.length) return { ok: false, reason: [...reasons][0] ?? 'No price for these dates.' };
  return { ok: true, options: options.sort((a, b) => a.totalUsd - b.totalUsd) };
}

function priceOption(
  c: Contract, q: StayQuery, room: Contract['rooms'][number], plan: MealPlan,
  tr: Contract['transfers'][number] | undefined, dates: string[], pCodes: string[], nights: number,
): StayOption | { reason: string } {
  let roomUsd = 0, extraUsd = 0, mealUsd = 0, transferUsd = 0, festiveUsd = 0;

  // Room price: nightly rates (best rate row whose minimum stay is met), or a package from the check-in season.
  const nightly = (period: string): { price: number; single?: number; basePlan: MealPlan; supplement?: Contract['mealSupplements'][number] } | null => {
    const rowsFor = (p: MealPlan) => c.rates.filter((r) => r.room === room.code && r.period === period && r.mealPlan === p && (r.minNights ?? 1) <= nights)
      .sort((a, b) => (b.minNights ?? 1) - (a.minNights ?? 1))[0];
    const direct = rowsFor(plan);
    if (direct) return { price: direct.price, single: direct.single, basePlan: plan };
    // Upgrade from a plan this room is priced on.
    const ups = c.mealSupplements.filter((s) => s.to === plan && (!s.periods.length || s.periods.includes(period)))
      .map((s) => ({ s, base: rowsFor(s.from) })).filter((x) => x.base);
    if (!ups.length) return null;
    const best = ups.sort((a, b) => a.base!.price - b.base!.price)[0]!;
    return { price: best.base!.price, single: best.base!.single, basePlan: best.s.from, supplement: best.s };
  };

  const pkg = c.packageRates.filter((p) => p.room === room.code && p.mealPlan === plan && p.period === pCodes[0] && (nights === p.nights || (nights > p.nights && p.extraNight > 0)))
    .sort((a, b) => (a.price + a.extraNight * (nights - a.nights)) - (b.price + b.extraNight * (nights - b.nights)))[0];
  const perNight = pCodes.map(nightly);
  const nightlyOk = perNight.every(Boolean);
  if (!pkg && !nightlyOk) return { reason: `No ${MEAL_LABEL[plan]} price for every night.` };
  const pkgPerRoom = pkg ? pkg.price + pkg.extraNight * (nights - pkg.nights) : Infinity;
  const nightlyPerRoom = (adults: number, kids: number) => nightlyOk ? perNight.reduce((s, n) => s + (adults === 1 && kids === 0 && n!.single !== undefined ? n!.single : n!.price), 0) : Infinity;

  for (const r of q.rooms) {
    const kidsCounted = r.childAges.filter((a) => a >= 2).length;
    const usePkg = pkgPerRoom < nightlyPerRoom(r.adults, kidsCounted);
    roomUsd += usePkg ? pkgPerRoom : nightlyPerRoom(r.adults, kidsCounted);
    const short = c.shortStaySupplements.filter((s) => nights <= s.maxNights).sort((a, b) => a.maxNights - b.maxNights)[0];
    if (short && !usePkg) roomUsd += short.perRoomNight * nights;

    // Who the base price covers: adults first, then the oldest children. Everyone after is an extra guest.
    const people: Person[] = [...Array.from({ length: r.adults }, () => ({ kind: 'adult' as const })), ...[...r.childAges].sort((a, b) => b - a).map((age) => ({ kind: 'child' as const, age }))];
    let childNo = 0;
    for (const [i, person] of people.entries()) {
      const beyond = i >= room.baseOccupancy;
      if (person.kind === 'child') childNo++;
      for (const [n, period] of pCodes.entries()) {
        const band = extraBand(c, room.code, period, plan, person, childNo, beyond);
        if (band === 'none') { if (beyond) return { reason: `No extra-guest price for ${room.name}.` }; }
        else {
          if (band.notAllowed) return { reason: `${room.name} doesn't take this many guests.` };
          if (beyond || band.sharing) extraUsd += band.price;
        }
        // Meal upgrade per person per night, when the plan comes from a supplement.
        const sup = !usePkg ? perNight[n]?.supplement : undefined;
        if (sup) mealUsd += personPrice(person, sup.adult, sup.child, sup.childAgeFrom, sup.childAgeTo, 0);
      }
    }

    if (tr && !tr.included) for (const [i, person] of people.entries()) if (i >= (tr.includedPerRoom ?? 0)) transferUsd += personPrice(person, tr.adult, tr.child, tr.childAgeFrom, tr.childAgeTo, tr.infant) * (tr.oneWay ? 2 : 1);

    for (const f of c.festive) {
      if (!(f.date >= q.checkIn && f.date < q.checkOut)) continue;
      let free = f.freeChildren ?? 0;
      for (const person of people) {
        if (person.kind === 'child' && (f.childAgeTo === undefined || person.age <= f.childAgeTo) && free > 0 && person.age >= (f.childAgeFrom ?? 0)) { free--; continue; }
        festiveUsd += personPrice(person, f.adult, f.child, f.childAgeFrom, f.childAgeTo, 0);
      }
    }
  }

  // Best single offer (offers don't stack).
  const lastNight = dates[dates.length - 1]!;
  const offer = c.offers.filter((o) =>
    (!o.bookBy || q.today <= o.bookBy) && (o.daysBefore === undefined || daysBetween(q.today, q.checkIn) >= o.daysBefore)
    && (!o.stayFrom || q.checkIn >= o.stayFrom) && (!o.stayTo || lastNight <= o.stayTo) && (!o.minNights || nights >= o.minNights))
    .sort((a, b) => b.pct - a.pct)[0];
  const discount = offer ? -((roomUsd + extraUsd + (offer.appliesTo === 'room_meals' ? mealUsd : 0)) * offer.pct) / 100 : 0;

  const lines: PriceLine[] = [{ label: `${room.name}, ${MEAL_LABEL[plan]} · ${nights} night${nights > 1 ? 's' : ''} × ${q.rooms.length} room${q.rooms.length > 1 ? 's' : ''}`, usd: roomUsd }];
  if (extraUsd) lines.push({ label: 'Extra guests', usd: extraUsd });
  if (mealUsd) lines.push({ label: `Meal upgrade to ${MEAL_LABEL[plan]}`, usd: mealUsd });
  if (discount) lines.push({ label: offer!.name, usd: discount });
  if (tr) lines.push({ label: `${tr.name} transfers${tr.included ? ' (included)' : ''}`, usd: transferUsd });
  if (festiveUsd) lines.push({ label: 'Compulsory festive dinners', usd: festiveUsd });

  let total = roomUsd + extraUsd + mealUsd + discount + transferUsd + festiveUsd;
  if (!c.taxes.included) {
    const service = (total * MV_TAX.serviceChargePct) / 100;
    const tgst = ((total + service) * MV_TAX.tgstPct) / 100;
    lines.push({ label: `Service charge ${MV_TAX.serviceChargePct}%`, usd: service }, { label: `TGST ${MV_TAX.tgstPct}%`, usd: tgst });
    total += service + tgst;
  }
  if (c.taxes.greenTaxIncluded === false || (c.taxes.greenTaxIncluded === undefined && !c.taxes.included)) {
    const rate = c.resort.inhabitedIsland ? MV_TAX.greenTaxIsland : MV_TAX.greenTaxResort;
    const payers = q.rooms.reduce((s, r) => s + r.adults + r.childAges.filter((a) => a >= MV_TAX.greenTaxMinAge).length, 0);
    const green = rate * payers * nights;
    lines.push({ label: `Green tax $${rate} × ${payers} × ${nights} nights`, usd: green });
    total += green;
  }

  return {
    roomCode: room.code, roomName: room.name, mealPlan: plan, mealLabel: MEAL_LABEL[plan],
    transfer: tr?.name, nights, totalUsd: cents(total),
    lines: lines.map((l) => ({ ...l, usd: cents(l.usd) })), offer: offer?.name,
  };
}

/** A person's price on a per-person line: child price inside the child band, adult price above it, infant price below it. */
function personPrice(p: Person, adult: number, child: number | undefined, from: number | undefined, to: number | undefined, infant: number): number {
  if (p.kind === 'adult') return adult;
  if (to !== undefined && p.age > to) return adult;
  if (from !== undefined && p.age < from) return infant;
  if (p.age < 2) return infant;
  return child ?? adult;
}

/** The extra-guest price row for this person, room and season. */
function extraBand(c: Contract, room: string, period: string, plan: MealPlan, p: Person, childNo: number, beyond: boolean): Contract['extraGuests'][number] | 'none' {
  const rows = c.extraGuests.filter((g) => (!g.rooms.length || g.rooms.includes(room)) && (!g.periods.length || g.periods.includes(period)) && (!g.mealPlans.length || g.mealPlans.includes(plan)) && (beyond || g.sharing));
  if (p.kind === 'adult') {
    const adults = rows.filter((g) => g.type === 'adult').sort((a, b) => b.ageTo - a.ageTo);
    return adults[0] ?? 'none';
  }
  const inAge = rows.filter((g) => p.age >= g.ageFrom && p.age <= g.ageTo && (!g.nth || (childNo >= g.nth.from && childNo <= g.nth.to)));
  const pick = inAge.find((g) => g.type !== 'adult') ?? inAge[0];
  if (pick) return pick;
  // Older than every child band: priced as an adult.
  const childTop = Math.max(-1, ...rows.filter((g) => g.type !== 'adult').map((g) => g.ageTo));
  if (p.age > childTop) return extraBand(c, room, period, plan, { kind: 'adult' }, childNo, beyond);
  // An infant with no row is free.
  return p.age < 2 ? { type: 'infant', ageFrom: 0, ageTo: 1.99, price: 0, rooms: [], periods: [], mealPlans: [], sharing: false, notAllowed: false } : 'none';
}
