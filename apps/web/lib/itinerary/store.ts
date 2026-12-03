'use client';
// In-memory itinerary store (Zustand); saved proposals live in Postgres.

import { create } from 'zustand';
import type { Itinerary, Hotel, Activity, FlightSelection, FlightLeg, Transfer, Day, DayInclusion, OwnItem } from './types';
// Shared with the server, which re-adds the total itself (never trusts this one).
import { itineraryNetPaise as recalcPrice } from './price';
import { stopIndexOfDay } from './display';

interface ItineraryStoreState {
  byId: Record<string, Itinerary>;
  upsert: (it: Itinerary) => void;
  get: (id: string) => Itinerary | undefined;
  /** stop: index into `destinations` (a trip can visit the same city twice). */
  changeHotel: (id: string, stop: number, hotel: Hotel) => void;
  removeHotel: (id: string, stop: number) => void;
  restoreHotel: (id: string, stop: number) => void;
  setFlight: (id: string, flight: FlightSelection | undefined) => void;
  setReturnFlight: (id: string, leg: FlightLeg | undefined) => void;
  addTransfer: (id: string, dayNo: number, transfer: Transfer) => void;
  setActivity: (id: string, dayNo: number, slot: 'morning'|'afternoon'|'evening', activity: Activity | undefined) => void;
  removeInclusion: (id: string, dayNo: number, transferId: string) => void;
  addOwnItem: (id: string, dayNo: number, item: OwnItem) => void;
  removeOwnItem: (id: string, dayNo: number, itemId: string) => void;
  /** pricePaise: the agency's visa fee for the whole party (0 or omitted = information only). */
  toggleVisa: (id: string, countryCode: string, included: boolean, pricePaise?: number) => void;
  setArrivalDetails: (id: string, dayNo: number, details: { flightNumber: string; arrivalTime: string }) => void;
  setDepartureDetails: (id: string, dayNo: number, details: { flightNumber: string; departureTime: string }) => void;
  /** The agent's own text for a day (shown to the customer). Empty text is ignored. */
  setNarrative: (id: string, dayNo: number, text: string) => void;
}

export const useItineraryStore = create<ItineraryStoreState>((set, get) => ({
  byId: {},
  upsert: (it) => set((s) => ({ byId: { ...s.byId, [it.id]: it } })),
  get: (id) => get().byId[id],

  setFlight: (id, flight) =>
    set((s) => {
      const cur = s.byId[id]; if (!cur) return s;
      // Preserve any existing return leg when replacing the outbound,
      // since outbound and return are selected independently.
      const next: Itinerary = { ...cur, flights: flight ? { ...flight, return: flight.return ?? (cur.flights?.return?.bundled ? undefined : cur.flights?.return) } : undefined };
      next.pricePaise = recalcPrice(next);
      next.pricePerAdultPaise = recalcPerAdult(next);
      return { byId: { ...s.byId, [id]: next } };
    }),

  addTransfer: (id, dayNo, transfer) =>
    set((s) => {
      const cur = s.byId[id]; if (!cur) return s;
      const next: Itinerary = {
        ...cur,
        days: cur.days.map((d) => d.dayNo === dayNo
          ? { ...d, inclusions: [...d.inclusions, { kind: 'transfer', transfer }] }
          : d,
        ),
      };
      next.pricePaise = recalcPrice(next);
      next.pricePerAdultPaise = recalcPerAdult(next);
      return { byId: { ...s.byId, [id]: next } };
    }),

  setReturnFlight: (id, leg) =>
    set((s) => {
      const cur = s.byId[id]; if (!cur) return s;
      if (!cur.flights) {
        // No outbound yet — can't attach a return alone. Caller should ensure outbound first.
        return s;
      }
      // A return ticket is one fare: taking its return off takes the whole ticket off.
      const bundled = !!cur.flights.return?.bundled;
      const next: Itinerary = { ...cur, flights: bundled ? undefined : { ...cur.flights, return: leg } };
      next.pricePaise = recalcPrice(next);
      next.pricePerAdultPaise = recalcPerAdult(next);
      return { byId: { ...s.byId, [id]: next } };
    }),

  changeHotel: (id, stop, hotel) =>
    set((s) => {
      const cur = s.byId[id]; if (!cur) return s;
      const next: Itinerary = { ...cur };
      next.destinations = cur.destinations.map((d, i) => {
        if (i !== stop) return d;
        const was = d.stay ?? d.removedStay;
        if (was) return { ...d, stay: { hotel, checkIn: was.checkIn, checkOut: was.checkOut }, removedStay: undefined };
        // No hotel yet in this city: the stay runs from its first day for its nights.
        const first = cur.days.find((x) => stopIndexOfDay(cur, x) === stop);
        if (!first) return d;
        const ci = new Date(`${first.date}T14:00:00Z`);   // hotel times are kept as UTC wall-clock (compose.ts)
        const co = new Date(ci); co.setUTCDate(co.getUTCDate() + d.nights); co.setUTCHours(12, 0, 0, 0);
        return { ...d, stay: { hotel, checkIn: ci.toISOString(), checkOut: co.toISOString() }, removedStay: undefined };
      });
      // Live transfers were searched and priced to the old hotel's address: drop them (the agent re-adds
      // them from the day card). Sample placeholders only carry a name, so they are renamed.
      // A room change keeps the same hotel, so its transfers still fit.
      const sameHotel = cur.destinations[stop]?.stay?.hotel.id === hotel.id;
      const stale = new Set(sameHotel ? [] : transfersTiedToHotel(cur, stop).map((x) => x.id));
      next.days = cur.days.map((day) => {
        if (!touchesStop(cur, day, stop)) return day;
        const here = stopIndexOfDay(cur, day) === stop;
        const inclusions = day.inclusions
          .filter((i) => i.kind !== 'transfer' || !stale.has(i.transfer.id))
          .map((i) => i.kind !== 'transfer' || !here ? i
            : i.transfer.kind === 'arrival' ? { kind: 'transfer' as const, transfer: { ...i.transfer, toName: hotel.name } }
            : i.transfer.kind === 'departure' ? { kind: 'transfer' as const, transfer: { ...i.transfer, fromName: hotel.name } }
            : i);
        // No overnight on the day they fly home.
        const overnight = here && day.type !== 'departure' ? { overnightAtHotelId: hotel.id } : {};
        return { ...day, ...overnight, inclusions };
      });
      next.pricePaise = recalcPrice(next);
      next.pricePerAdultPaise = recalcPerAdult(next);
      return { byId: { ...s.byId, [id]: next } };
    }),

  removeHotel: (id, stop) =>
    set((s) => {
      const cur = s.byId[id]; if (!cur) return s;
      const next: Itinerary = {
        ...cur,
        destinations: cur.destinations.map((d, i) => (i === stop && d.stay ? { ...d, stay: undefined, removedStay: d.stay } : d)),
      };
      next.pricePaise = recalcPrice(next);
      next.pricePerAdultPaise = recalcPerAdult(next);
      return { byId: { ...s.byId, [id]: next } };
    }),

  restoreHotel: (id, stop) =>
    set((s) => {
      const cur = s.byId[id]; if (!cur) return s;
      const next: Itinerary = {
        ...cur,
        destinations: cur.destinations.map((d, i) => (i === stop && d.removedStay ? { ...d, stay: d.removedStay, removedStay: undefined } : d)),
      };
      next.pricePaise = recalcPrice(next);
      next.pricePerAdultPaise = recalcPerAdult(next);
      return { byId: { ...s.byId, [id]: next } };
    }),

  setActivity: (id, dayNo, slot, activity) =>
    set((s) => {
      const cur = s.byId[id]; if (!cur) return s;
      const next: Itinerary = {
        ...cur,
        days: cur.days.map((d) => (d.dayNo === dayNo ? { ...d, [slot]: activity } : d)),
      };
      next.pricePaise = recalcPrice(next);
      next.pricePerAdultPaise = recalcPerAdult(next);
      return { byId: { ...s.byId, [id]: next } };
    }),

  removeInclusion: (id, dayNo, transferId) =>
    set((s) => {
      const cur = s.byId[id]; if (!cur) return s;
      const next: Itinerary = {
        ...cur,
        days: cur.days.map((d) => (d.dayNo === dayNo ? { ...d, inclusions: d.inclusions.filter((i) => i.kind !== 'transfer' || i.transfer.id !== transferId) } : d)),
      };
      next.pricePaise = recalcPrice(next);
      next.pricePerAdultPaise = recalcPerAdult(next);
      return { byId: { ...s.byId, [id]: next } };
    }),

  addOwnItem: (id, dayNo, item) => set((s) => editInclusions(s, id, dayNo, (list) => [...list, { kind: 'own', item }])),
  removeOwnItem: (id, dayNo, itemId) => set((s) => editInclusions(s, id, dayNo, (list) => list.filter((i) => i.kind !== 'own' || i.item.id !== itemId))),

  toggleVisa: (id, countryCode, included, pricePaise) =>
    set((s) => {
      const cur = s.byId[id]; if (!cur) return s;
      const next: Itinerary = { ...cur, visa: cur.visa.map((v) => v.countryCode === countryCode ? { ...v, included, pricePaise: included && pricePaise ? pricePaise : 0 } : v) };
      next.pricePaise = recalcPrice(next);
      next.pricePerAdultPaise = recalcPerAdult(next);
      return { byId: { ...s.byId, [id]: next } };
    }),

  setArrivalDetails: (id, dayNo, details) =>
    set((s) => {
      const cur = s.byId[id]; if (!cur) return s;
      return { byId: { ...s.byId, [id]: { ...cur, days: cur.days.map((d) => d.dayNo === dayNo ? { ...d, arrivalDetails: details } : d) } } };
    }),

  setDepartureDetails: (id, dayNo, details) =>
    set((s) => {
      const cur = s.byId[id]; if (!cur) return s;
      return { byId: { ...s.byId, [id]: { ...cur, days: cur.days.map((d) => d.dayNo === dayNo ? { ...d, departureDetails: details } : d) } } };
    }),

  setNarrative: (id, dayNo, text) =>
    set((s) => {
      const cur = s.byId[id]; const t = text.trim().slice(0, NARRATIVE_MAX);
      if (!cur || !t) return s;
      return { byId: { ...s.byId, [id]: { ...cur, days: cur.days.map((d) => d.dayNo === dayNo ? { ...d, narrative: t } : d) } } };
    }),
}));

function editInclusions(s: ItineraryStoreState, id: string, dayNo: number, f: (list: DayInclusion[]) => DayInclusion[]) {
  const cur = s.byId[id]; if (!cur) return s;
  const next: Itinerary = { ...cur, days: cur.days.map((d) => (d.dayNo === dayNo ? { ...d, inclusions: f(d.inclusions) } : d)) };
  next.pricePaise = recalcPrice(next);
  next.pricePerAdultPaise = recalcPerAdult(next);
  return { byId: { ...s.byId, [id]: next } };
}

export const NARRATIVE_MAX = 2000;

function recalcPerAdult(it: Itinerary): number {
  const adults = it.intake.rooms.reduce((s, r) => s + r.adults, 0) || 1;
  return Math.round(it.pricePaise / adults);
}

// A day whose transfers start or end at this stop's hotel: the stop's own days and the next stop's travel day.
function touchesStop(it: Itinerary, day: Day, stop: number): boolean {
  const at = stopIndexOfDay(it, day);
  return at === stop || (day.type === 'transit' && at === stop + 1);
}

/** Live transfers and car hires that use this stop's hotel as a pickup or drop-off point. */
export function transfersTiedToHotel(it: Itinerary, stop: number): Array<{ dayNo: number; id: string }> {
  const out: Array<{ dayNo: number; id: string }> = [];
  for (const day of it.days) {
    if (!touchesStop(it, day, stop)) continue;
    for (const i of day.inclusions) {
      if (i.kind === 'transfer' && (i.transfer.leamigo || i.transfer.leamigoRental || !i.transfer.id.startsWith('tx_'))) out.push({ dayNo: day.dayNo, id: i.transfer.id });
    }
  }
  return out;
}
