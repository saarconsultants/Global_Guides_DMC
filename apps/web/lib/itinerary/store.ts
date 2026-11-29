'use client';
// In-memory itinerary store (Zustand). Will be replaced with Postgres persistence in task C.

import { create } from 'zustand';
import type { Itinerary, Hotel, Activity, FlightSelection, FlightLeg, Transfer } from './types';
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
  toggleVisa: (id: string, countryCode: string, included: boolean) => void;
  toggleInsurance: (id: string, included: boolean) => void;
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
        if (d.cityCode !== cityCode || !d.stay) return d;
        const ci = new Date(d.stay.checkIn); const co = new Date(d.stay.checkOut);
        return { ...d, stay: { hotel, checkIn: ci.toISOString(), checkOut: co.toISOString() } };
      });
      // A live transfer leg was quoted to the old hotel's address: drop it so booking asks to re-pick the
      // transfer instead of sending the car to the old hotel.
      const oldName = cur.destinations.find((d) => d.cityCode === cityCode)?.stay?.hotel.name;
      const repoint = (t: Transfer, patch: Partial<Transfer>): Transfer => { const { leamigo: _stale, ...rest } = t; return { ...rest, ...patch }; };
      next.days = cur.days.map((day) => ({
        ...day,
        overnightAtHotelId: day.cityCode === cityCode ? hotel.id : day.overnightAtHotelId,
        inclusions: day.inclusions.map((i) => {
          if (i.kind !== 'transfer') return i;
          if (day.cityCode === cityCode && i.transfer.kind === 'arrival') return { kind: 'transfer', transfer: repoint(i.transfer, { toName: hotel.name }) };
          if (day.cityCode === cityCode && i.transfer.kind === 'departure') return { kind: 'transfer', transfer: repoint(i.transfer, { fromName: hotel.name }) };
          if (i.transfer.kind === 'inter-city' && oldName && (i.transfer.toName === oldName || i.transfer.fromName === oldName)) {
            return { kind: 'transfer', transfer: repoint(i.transfer, i.transfer.toName === oldName ? { toName: hotel.name } : { fromName: hotel.name }) };
          }
          return i;
        }),
      }));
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

  toggleVisa: (id, countryCode, included) =>
    set((s) => {
      const cur = s.byId[id]; if (!cur) return s;
      return { byId: { ...s.byId, [id]: { ...cur, visa: cur.visa.map((v) => v.countryCode === countryCode ? { ...v, included } : v) } } };
    }),

  toggleInsurance: (id, included) =>
    set((s) => {
      const cur = s.byId[id]; if (!cur) return s;
      const next = { ...cur, insurance: { ...cur.insurance, included, pricePaise: included ? 250000 : 0 } };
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
