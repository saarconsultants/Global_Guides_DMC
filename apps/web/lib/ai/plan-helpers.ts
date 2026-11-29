// Pure helpers for the AI trip architect (no I/O, so lib/ai/plan-helpers.check.ts can test them).

import type { Activity, Hotel, Room } from '@/lib/itinerary/types';

export const DEFAULT_CHILD_AGE = 8;

/** Rooms to ask suppliers for: adults spread evenly (each room at least one adult), children dealt round-robin with their ages. */
export function splitRooms(adults: number, children: number, rooms: number | undefined, childAges: number[] = []): Room[] {
  const a = Math.max(1, Math.floor(adults));
  const c = Math.max(0, Math.floor(children));
  const n = Math.min(a, Math.max(1, Math.floor(rooms ?? Math.ceil(a / 2))));
  const list: Room[] = Array.from({ length: n }, (_, i) => ({ adults: Math.floor(a / n) + (i < a % n ? 1 : 0), children: 0, childAges: [] }));
  for (let k = 0; k < c; k++) {
    const r = list[k % n]!;
    r.children += 1;
    r.childAges!.push(Number.isFinite(childAges[k]) ? Math.min(17, Math.max(0, Math.round(childAges[k]!))) : DEFAULT_CHILD_AGE);
  }
  return list;
}

/** Hotel menu order for a tier: standard = cheapest first; premium / luxury = most stars, then cheapest. */
export function sortHotelsForTier(hotels: Hotel[], budget: 'standard' | 'premium' | 'luxury' | undefined): Hotel[] {
  return [...hotels].sort((x, y) =>
    budget === 'premium' || budget === 'luxury'
      ? (y.stars - x.stars) || (x.pricePerNightPaise - y.pricePerNightPaise)
      : x.pricePerNightPaise - y.pricePerNightPaise);
}

/** Activities that mention words from the agent's notes come first; the incoming order is kept otherwise (stable sort). */
export function rankActivitiesByNotes(acts: Activity[], notes: string | undefined): Activity[] {
  const words = (notes ?? '').toLowerCase().match(/[a-z]{4,}/g) ?? [];
  if (!words.length) return acts;
  const score = (a: Activity) => words.filter((w) => a.name.toLowerCase().includes(w)).length;
  return [...acts].sort((x, y) => score(y) - score(x));
}
