// Sample inventory has made-up prices: fine for a draft, never for a sale.
// Anything without a live supplier price stops the booking until it is replaced.

import { isLive } from '@gg/hotelbeds';
import { isLive as unifyLive } from '@gg/unifystays';
import { isLive as leamigoLive } from '@gg/leamigo';
import type { Itinerary } from '@/lib/itinerary/types';

export interface SampleItem { cityName: string; hotelName: string; reason: string }

export function sampleItems(it: Itinerary): SampleItem[] {
  const out: SampleItem[] = [];
  // Transfers and activities are bookable only through Leamigo (confirm.ts has no other booking path).
  const lm = leamigoLive();
  const notHere = 'This item can’t be booked here yet. Pick another option for it or remove it in the builder.';
  for (const d of it.destinations) {
    const h = d.stay?.hotel;
    if (h && !((h.id.startsWith('HB-') && isLive('hotels')) || (h.id.startsWith('US-') && unifyLive()))) {
      out.push({ cityName: d.cityName, hotelName: h.name, reason: 'Sample price with no live hotel supplier. Remove this hotel from the trip to book the rest.' });
    }
  }
  for (const day of it.days ?? []) {
    for (const inc of day.inclusions ?? []) {
      if (inc.kind !== 'transfer') continue;
      const id = inc.transfer.id;
      if (!(lm && (id.startsWith('LM-') || id.startsWith('LMR-')))) {
        out.push({ cityName: `Day ${day.dayNo}`, hotelName: `${inc.transfer.fromName} → ${inc.transfer.toName}`, reason: id.startsWith('tx_') ? 'Sample price. Pick a live transfer or remove it in the builder.' : notHere });
      }
    }
    for (const slot of ['morning', 'afternoon', 'evening'] as const) {
      const a = day[slot];
      if (a && !(lm && a.id.startsWith('LMA-'))) {
        out.push({ cityName: `Day ${day.dayNo}`, hotelName: a.name, reason: a.id.startsWith('ACT-') || a.id.startsWith('LMA-') ? notHere : 'Sample price. Pick a live activity or remove it in the builder.' });
      }
    }
  }
  return out;
}
