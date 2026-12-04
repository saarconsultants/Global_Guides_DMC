// Sample inventory has made-up prices: fine for a draft, never for a sale.
// Anything without a live supplier price stops the booking until it is replaced.

import { isLive } from '@gg/hotelbeds';
import { isLive as unifyLive } from '@gg/unifystays';
import { isLive as leamigoLive } from '@gg/leamigo';
import type { Supplier } from '@/lib/flags';
import type { Itinerary } from '@/lib/itinerary/types';
import { leamigoLegs } from './leamigo';

export interface SampleItem { cityName: string; hotelName: string; reason: string }

export function sampleItems(it: Itinerary): SampleItem[] {
  const out: SampleItem[] = [];
  // Transfers and activities are bookable only through Leamigo (confirm.ts has no other booking path).
  const lm = leamigoLive();
  const notHere = 'This item can’t be booked here yet. Pick another option for it or remove it in the builder.';
  for (const d of it.destinations) {
    const h = d.stay?.hotel;
    if (h && !((h.id.startsWith('HB-') && isLive('hotels')) || (h.id.startsWith('US-') && unifyLive()) || h.id.startsWith('CR-'))) {
      out.push({ cityName: d.cityName, hotelName: h.name, reason: 'Indicative price with no live hotel supplier. Remove this hotel from the trip to book the rest.' });
    }
  }
  for (const day of it.days ?? []) {
    for (const inc of day.inclusions ?? []) {
      if (inc.kind !== 'transfer') continue;
      const id = inc.transfer.id;
      if (!(lm && (id.startsWith('LM-') || id.startsWith('LMR-')))) {
        out.push({ cityName: `Day ${day.dayNo}`, hotelName: `${inc.transfer.fromName} → ${inc.transfer.toName}`, reason: id.startsWith('tx_') ? 'Indicative price. Pick a live transfer or remove it in the builder.' : notHere });
      }
    }
    for (const slot of ['morning', 'afternoon', 'evening'] as const) {
      const a = day[slot];
      if (a && !(lm && a.id.startsWith('LMA-'))) {
        out.push({ cityName: `Day ${day.dayNo}`, hotelName: a.name, reason: a.id.startsWith('ACT-') || a.id.startsWith('LMA-') ? notHere : 'Indicative price. Pick a live activity or remove it in the builder.' });
      }
    }
  }
  return out;
}

// ── Supplier test systems (DECISIONS.md "BOOKINGS_ALLOW_TEST_SUPPLIERS") ─────────

/** The live suppliers this trip books with: the same rules confirmProposalBooking uses. */
export function bookingSuppliers(it: Itinerary): Supplier[] {
  const out: Supplier[] = [];
  if (isLive('hotels') && it.destinations.some((d) => d.stay?.hotel.id.startsWith('HB-'))) out.push('HOTELBEDS');
  if (unifyLive() && it.destinations.some((d) => d.stay?.hotel.id.startsWith('US-'))) out.push('UNIFYSTAYS');
  if (leamigoLive() && leamigoLegs(it).length) out.push('LEAMIGO');
  return out;
}

export const TEST_BLOCKED_REASON = 'Online booking is not switched on yet for this trip. Contact Global Guides to book it.';
export const TEST_MIXED_REASON = 'Part of this trip would be booked for real and part only as a test, so it can’t be booked in one go. Contact Global Guides to book it.';

export type BookingMode = { mode: 'LIVE' | 'TEST' } | { mode: 'BLOCKED'; reason: string };

/** One mode for the whole trip. Mixed real and test suppliers are refused: a test booking skips the
 *  wallet charge, which must never happen for a real reservation. */
export function combineModes(modes: Array<'LIVE' | 'TEST' | 'BLOCKED'>): BookingMode {
  if (modes.includes('BLOCKED')) return { mode: 'BLOCKED', reason: TEST_BLOCKED_REASON };
  if (modes.includes('TEST')) return modes.includes('LIVE') ? { mode: 'BLOCKED', reason: TEST_MIXED_REASON } : { mode: 'TEST' };
  return { mode: 'LIVE' };
}
