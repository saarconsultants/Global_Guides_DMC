'use server';
// Compose an itinerary server-side, pulling live hotel inventory (every live hotel supplier) for
// each destination before delegating to the (pure, sync) composeItinerary function.
//
// Strategy:
//   Hotels    — per destination, live availability → pick median by price matching the requested
//               star rating. Falls back to sample hotels.
//   Transfers — after compose, lib/itinerary/enrich-transfers swaps placeholder transfers for live
//               Hotelbeds / Leamigo quotes where it can.

import { searchLiveHotels, anyHotelSupplierLive } from '@/lib/hotels/live';
import { composeItinerary } from '@/lib/itinerary/compose';
import { enrichTransfers } from '@/lib/itinerary/enrich-transfers';
import type { Hotel, IntakeForm, Itinerary } from '@/lib/itinerary/types';

const HOTEL_CHECKIN_HOUR = 14;
const HOTEL_CHECKOUT_HOUR = 12;

export async function composeItineraryAction(intake: IntakeForm): Promise<Itinerary> {
  // Cap live enrichment at 9s so the intake page never hangs on a slow supplier (this action runs
  // under the calling page's default function timeout); on timeout ship the sample-priced trip.
  try {
    return await Promise.race([
      composeWithLive(intake),
      new Promise<Itinerary>((_, reject) => setTimeout(() => reject(new Error('compose-deadline')), 9_000)),
    ]);
  } catch (e) {
    console.warn('[compose] live enrichment timed out or failed, falling back to mock:', (e as Error)?.message ?? e);
    return composeItinerary(intake);
  }
}

async function composeWithLive(intake: IntakeForm): Promise<Itinerary> {
  const overrides: Record<string, Hotel> = {};

  if (anyHotelSupplierLive()) {
    // Walk destinations, fetching live hotels in parallel — but with realistic
    // check-in/out per destination based on the running day offset.
    const startDate = new Date(intake.departureDate);
    let dayOffset = 0;

    const fetches = intake.destinations.map((d) => {
      const ci = addDays(startDate, dayOffset);
      ci.setHours(HOTEL_CHECKIN_HOUR, 0, 0, 0);
      const co = addDays(ci, d.nights);
      co.setHours(HOTEL_CHECKOUT_HOUR, 0, 0, 0);
      dayOffset += d.nights;
      return {
        cityCode: d.cityCode,
        checkIn: ci.toISOString().slice(0, 10),
        checkOut: co.toISOString().slice(0, 10),
      };
    });

    const results = await Promise.allSettled(
      fetches.map((f) =>
        searchLiveHotels({
          cityCode: f.cityCode,
          checkIn: f.checkIn,
          checkOut: f.checkOut,
          rooms: intake.rooms.map((r) => ({ adults: r.adults, children: r.children, childAges: r.childAges })),
          minStars: intake.starRating,
          fast: true,
        }),
      ),
    );

    for (let i = 0; i < results.length; i++) {
      const r = results[i];
      const cityCode = fetches[i]!.cityCode;
      if (!r || r.status !== 'fulfilled') continue;
      const hotels = r.value.hotels;
      if (hotels.length === 0) continue;

      const star = intake.starRating;
      // Filter to requested star tier; if no exact matches, take 4★+, then anything 3★+.
      const filtered =
        star && hotels.some((h) => h.stars === star) ? hotels.filter((h) => h.stars === star) :
        hotels.some((h) => h.stars >= 4) ? hotels.filter((h) => h.stars >= 4) :
        hotels;

      const sorted = [...filtered].sort((a, b) => a.pricePerNightPaise - b.pricePerNightPaise);
      const median = sorted[Math.floor(sorted.length / 2)]!;

      overrides[cityCode] = median;
    }
  }

  const itinerary = composeItinerary(intake, overrides);

  await enrichTransfers(itinerary);
  return itinerary;
}

function addDays(d: Date, n: number): Date {
  const x = new Date(d); x.setDate(x.getDate() + n); return x;
}
