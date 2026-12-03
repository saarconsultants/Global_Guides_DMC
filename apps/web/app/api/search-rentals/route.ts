// POST /api/search-rentals — Leamigo hourly car-with-driver from the hotel.
// Body: { hotel: { name, address?, latitude, longitude }, pickupDate, pickupTime, hours, passengers }

import { NextResponse } from 'next/server';
import { getActor } from '@/lib/auth/ctx';
import { searchRentals, isLive } from '@gg/leamigo';
import { hotelPoint, cityPoint, cancellationText } from '@/lib/transfers/leamigo';
import type { Transfer } from '@/lib/itinerary/types';
import { scaleTransfer, upBy } from '@/lib/itinerary/sell-view';
import { counsellorSellPcts } from '@/lib/search/sell-markups';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  // The proxy only checks that a cookie exists; this re-checks the user (removed staff, suspended agency).
  const actor = await getActor();
  if (!actor) return NextResponse.json({ ok: false, error: 'Your session has ended. Please sign in again.' }, { status: 401 });
  const b = await req.json().catch(() => null);
  let pickup = hotelPoint(b?.hotel);
  try { pickup ??= await cityPoint(b?.cityCode); } catch (e: any) {
    console.error('[search-rentals] city position', e?.message ?? e);
    return NextResponse.json({ ok: false, error: 'Car-with-driver prices couldn\u2019t load. Try again in a minute.' });
  }
  const hours = Math.round(Number(b?.hours));
  if (!pickup || !/^\d{4}-\d{2}-\d{2}$/.test(b?.pickupDate ?? '') || !/^\d{2}:\d{2}$/.test(b?.pickupTime ?? '') || !(hours >= 1 && hours <= 24)) {
    return NextResponse.json({ ok: false, error: 'Missing pickup location, date, time or hours.' }, { status: 400 });
  }
  if (!isLive()) return NextResponse.json({ ok: true, rentals: [], warning: 'Car-with-driver rentals aren\u2019t available right now.', failed: true });
  const passengers = Math.max(1, Number(b.passengers) || 1);
  try {
    const res = await searchRentals({ pickup, pickupDate: b.pickupDate, pickupTime: b.pickupTime, hours, passengers });
    // One row per provider + vehicle (Leamigo repeats identical offers).
    const seen = new Set<string>();
    const rentals: Transfer[] = [];
    for (const r of res.rentals) {
      const k = `${r.providerId}|${r.vehicleName}`;
      if (seen.has(k) || (r.maxPax && r.maxPax < passengers)) continue;
      seen.add(k);
      rentals.push({
        id: r.id,
        kind: 'rental',
        fromName: b.hotel?.name ?? 'City centre',
        toName: `${r.hours} hours at disposal`,
        vehicle: 'PRIVATE',
        bagsAllowed: r.maxLuggage,
        pricePaise: r.pricePaise,
        description: [r.vehicleName, `${r.hours}h`, r.kmsIncluded ? `${r.kmsIncluded} km included` : '', r.minimumHours ? `${r.minimumHours}h minimum` : '', r.instantConfirmation ? 'instant confirmation' : '', r.cityRadiusOnly ? 'within city' : '', r.tollsAndParkingIncluded ? 'tolls & parking included' : 'tolls & parking extra', r.freeCancellation ? 'free cancellation' : ''].filter(Boolean).join(' · '),
        supplierInfo: {
          vehicleName: r.vehicleName, models: r.vehicleModels, photo: r.vehicleImg,
          maxPassengers: r.maxPax, maxLuggage: r.maxLuggage, kmsIncluded: r.kmsIncluded, minimumHours: r.minimumHours,
          features: [
            r.instantConfirmation && 'Instant confirmation', r.freeCancellation && 'Free cancellation',
            r.tollsAndParkingIncluded && 'Tolls and parking included', r.cityRadiusOnly && 'Within the city only',
          ].filter(Boolean) as string[],
          cancellation: cancellationText(r.cancellation),
          category: r.vehicleCategory, hourlyPaise: r.hourlyPaise,
        },
        leamigoRental: { pickup, pickupDate: b.pickupDate, pickupTime: b.pickupTime, hours, passengers, providerId: r.providerId, vehicleName: r.vehicleName },
      });
    }
    // Counsellors get customer-level prices only (lib/itinerary/sell-view).
    const pcts = await counsellorSellPcts(actor);
    // The adapter's warning names the supplier and mostly means "no offers": log it, the empty list says the rest.
    if (res.warning) console.warn('[search-rentals]', res.warning);
    return NextResponse.json({ ok: true, rentals: pcts ? rentals.map((t) => scaleTransfer(t, upBy(pcts.TRANSFER))) : rentals });
  } catch (e: any) {
    console.error('[search-rentals]', e?.message ?? e);
    return NextResponse.json({ ok: false, error: 'Car-with-driver prices couldn\u2019t load. Try again in a minute.' });
  }
}
