'use client';
// In-memory itinerary store (Zustand). Will be replaced with Postgres persistence in task C.

import { create } from 'zustand';
import type { Itinerary, Hotel, Activity, FlightSelection, FlightLeg, Transfer, Day } from './types';
// Shared with the server, which re-adds the total itself (never trusts this one).
import { itineraryNetPaise as recalcPrice } from './price';

interface ItineraryStoreState {
  byId: Record<string, Itinerary>;
  upsert: (it: Itinerary) => void;
  get: (id: string) => Itinerary | undefined;
  changeHotel: (id: string, cityCode: string, hotel: Hotel) => void;
  removeHotel: (id: string, cityCode: string) => void;
  restoreHotel: (id: string, cityCode: string) => void;
  setFlight: (id: string, flight: FlightSelection | undefined) => void;
  setReturnFlight: (id: string, leg: FlightLeg | undefined) => void;
  addTransfer: (id: string, dayNo: number, transfer: Transfer) => void;
  setActivity: (id: string, dayNo: number, slot: 'morning'|'afternoon'|'evening', activity: Activity | undefined) => void;
  removeInclusion: (id: string, dayNo: number, transferId: string) => void;
  /** pricePaise: the agency's visa fee for the whole party (0 or omitted = information only). */
  toggleVisa: (id: string, countryCode: string, included: boolean, pricePaise?: number) => void;
  setArrivalDetails: (id: string, dayNo: number, details: { flightNumber: string; arrivalTime: string }) => void;
  setDepartureDetails: (id: string, dayNo: number, details: { flightNumber: string; departureTime: string }) => void;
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
      const next: Itinerary = { ...cur, flights: flight ? { ...flight, return: flight.return ?? cur.flights?.return } : undefined };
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
      const next: Itinerary = { ...cur, flights: { ...cur.flights, return: leg } };
      next.pricePaise = recalcPrice(next);
      next.pricePerAdultPaise = recalcPerAdult(next);
      return { byId: { ...s.byId, [id]: next } };
    }),

  changeHotel: (id, cityCode, hotel) =>
    set((s) => {
      const cur = s.byId[id]; if (!cur) return s;
      const next: Itinerary = { ...cur };
      next.destinations = cur.destinations.map((d) => {
        if (d.cityCode !== cityCode) return d;
        const was = d.stay ?? d.removedStay;
        if (was) return { ...d, stay: { hotel, checkIn: was.checkIn, checkOut: was.checkOut }, removedStay: undefined };
        // No hotel yet in this city: the stay runs from its first day for its nights.
        const first = cur.days.find((x) => x.cityCode === cityCode);
        if (!first) return d;
        const ci = new Date(`${first.date}T14:00:00`);
        const co = new Date(ci); co.setDate(co.getDate() + d.nights); co.setHours(12, 0, 0, 0);
        return { ...d, stay: { hotel, checkIn: ci.toISOString(), checkOut: co.toISOString() }, removedStay: undefined };
      });
      // Live transfers were searched and priced to the old hotel's address: drop them (the agent re-adds
      // them from the day card). Sample placeholders only carry a name, so they are renamed.
      const stale = new Set(transfersTiedToHotel(cur, cityCode).map((x) => x.id));
      next.days = cur.days.map((day) => {
        if (!touchesCity(day, cityCode)) return day;
        const inclusions = day.inclusions
          .filter((i) => i.kind !== 'transfer' || !stale.has(i.transfer.id))
          .map((i) => i.kind !== 'transfer' || day.cityCode !== cityCode ? i
            : i.transfer.kind === 'arrival' ? { kind: 'transfer' as const, transfer: { ...i.transfer, toName: hotel.name } }
            : i.transfer.kind === 'departure' ? { kind: 'transfer' as const, transfer: { ...i.transfer, fromName: hotel.name } }
            : i);
        // No overnight on the day they fly home.
        const overnight = day.cityCode === cityCode && day.type !== 'departure' ? { overnightAtHotelId: hotel.id } : {};
        return { ...day, ...overnight, inclusions };
      });
      next.pricePaise = recalcPrice(next);
      next.pricePerAdultPaise = recalcPerAdult(next);
      return { byId: { ...s.byId, [id]: next } };
    }),

  removeHotel: (id, cityCode) =>
    set((s) => {
      const cur = s.byId[id]; if (!cur) return s;
      const next: Itinerary = {
        ...cur,
        destinations: cur.destinations.map((d) => (d.cityCode === cityCode && d.stay ? { ...d, stay: undefined, removedStay: d.stay } : d)),
      };
      next.pricePaise = recalcPrice(next);
      next.pricePerAdultPaise = recalcPerAdult(next);
      return { byId: { ...s.byId, [id]: next } };
    }),

  restoreHotel: (id, cityCode) =>
    set((s) => {
      const cur = s.byId[id]; if (!cur) return s;
      const next: Itinerary = {
        ...cur,
        destinations: cur.destinations.map((d) => (d.cityCode === cityCode && d.removedStay ? { ...d, stay: d.removedStay, removedStay: undefined } : d)),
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
}));

function recalcPerAdult(it: Itinerary): number {
  const adults = it.intake.rooms.reduce((s, r) => s + r.adults, 0) || 1;
  return Math.round(it.pricePaise / adults);
}

// A day whose transfers start or end at this city's hotel: the city's own days and the next city's travel day.
function touchesCity(day: Day, cityCode: string): boolean {
  return day.cityCode === cityCode || (day.type === 'transit' && day.fromCityCode === cityCode);
}

/** Live transfers and car hires that use this city's hotel as a pickup or drop-off point. */
export function transfersTiedToHotel(it: Itinerary, cityCode: string): Array<{ dayNo: number; id: string }> {
  const out: Array<{ dayNo: number; id: string }> = [];
  for (const day of it.days) {
    if (!touchesCity(day, cityCode)) continue;
    for (const i of day.inclusions) {
      if (i.kind === 'transfer' && (i.transfer.leamigo || i.transfer.leamigoRental || !i.transfer.id.startsWith('tx_'))) out.push({ dayNo: day.dayNo, id: i.transfer.id });
    }
  }
  return out;
}
