// Put a searched activity or ride on an existing trip. Pure. The price was worked out for one date, city and
// party, so only a day that matches all three is offered. The item waits in this tab until the builder opens.
import type { Activity, Day, Room, Transfer } from './types';

export const ITEM_HANDOFF_KEY = 'gg-pending-item';
export type Slot = 'morning' | 'afternoon' | 'evening';
export interface TripNeed {
  kind: 'activity' | 'arrival' | 'departure' | 'inter-city' | 'rental';
  date: string; cityCode: string; fromCityCode?: string;
  adults: number; children: number;
  /** Rides only count heads; activities price adults and children apart. */
  headsOnly?: boolean;
}
export interface DayChoice { dayNo: number; date: string; cityName: string; free: Slot[] }
export interface TripChoice { id: string; code: string; name: string; status: string; customer: string; days: DayChoice[] }
export type PendingItem = { itineraryId: string; dayNo: number } & ({ slot: Slot; activity: Activity } | { transfer: Transfer });

export function fitsTrip(trip: { days: Day[]; rooms?: Room[] }, need: TripNeed): DayChoice[] {
  const adults = (trip.rooms ?? []).reduce((s, r) => s + (r.adults || 0), 0);
  const children = (trip.rooms ?? []).reduce((s, r) => s + (r.children || 0), 0);
  if (need.headsOnly ? adults + children !== need.adults + need.children : adults !== need.adults || children !== need.children) return [];
  return trip.days.filter((d) => {
    if (d.date !== need.date || d.cityCode !== need.cityCode) return false;
    if (need.kind === 'activity') return d.type !== 'transit';
    if (need.kind === 'rental') return d.type === 'stay';
    if (need.kind === 'inter-city') return d.type === 'transit' && d.fromCityCode === need.fromCityCode;
    return d.type === need.kind;
  }).map((d) => ({ dayNo: d.dayNo, date: d.date, cityName: d.cityName, free: (['morning', 'afternoon', 'evening'] as const).filter((s) => !d[s]) }))
    .filter((d) => need.kind !== 'activity' || d.free.length > 0);
}
