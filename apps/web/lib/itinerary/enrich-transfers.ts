// Server-only: swap the placeholder transfers of a composed trip for live quotes.
// Arrival / departure: Hotelbeds (airport IATA + hotel code) and Leamigo (coordinates) are asked in
// parallel; the cheapest private option wins. Inter-city: only Leamigo can quote hotel to hotel, so it
// replaces the placeholder price when both hotels have supplier coordinates. Quotes that miss the
// deadline are ignored, so a placeholder that is not replaced stays a sample (tx_) price.
// Not a 'use server' file on purpose: exports here must not become public server actions.

import { searchTransfers, isLive } from '@gg/hotelbeds';
import { itineraryNetPaise } from '@/lib/itinerary/price';
import { stopIndexOfDay } from '@/lib/itinerary/display';
import { cityInfo } from '@/lib/itinerary/mock-inventory';
import { airportPlace } from '@/lib/airport-coords';
import { quoteLeamigoLeg, hotelPoint, pickDefault, leamigoIsLive, type PlacePoint } from '@/lib/transfers/leamigo';
import type { Itinerary, Transfer, TransferVehicle } from '@/lib/itinerary/types';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, Math.max(0, ms)));

/**
 * Re-quote transfers in place and re-price the trip. Only days that still carry a transfer are asked.
 * onlyCities: process only days in these cities (a transit day also when the previous stop is listed).
 * deadline: epoch ms; quotes that arrive later are ignored (the caller has stopped waiting).
 * Returns timedOut: true when some quotes were still out at the deadline.
 */
export async function enrichTransfers(itinerary: Itinerary, opts: { onlyCities?: Set<string>; deadline?: number } = {}): Promise<{ timedOut: boolean }> {
  const hbTransfersLive = isLive('transfers');
  const lmLive = leamigoIsLive();
  if (!hbTransfersLive && !lmLive) return { timedOut: false };
  const { onlyCities, deadline } = opts;
  const rooms = itinerary.intake.rooms;
  const adults = rooms.reduce((s, r) => s + r.adults, 0) || 1;
  const pax = adults + rooms.reduce((s, r) => s + (r.children ?? 0), 0);
  const picks = new Map<number, Transfer>();   // dayNo -> live transfer, applied once the wait ends

  const all = Promise.allSettled(
    itinerary.days.map(async (day) => {
      try {
        if (!day.inclusions.some((inc) => inc.kind === 'transfer')) return;
        const destIdx = stopIndexOfDay(itinerary, day);
        if (onlyCities && !onlyCities.has(day.cityCode) && !(day.type === 'transit' && onlyCities.has(itinerary.destinations[destIdx - 1]?.cityCode ?? ''))) return;
        const hotel = itinerary.destinations[destIdx]?.stay?.hotel;
        if (!hotel) return;
        const city = cityInfo(day.cityCode);

        let kind: Transfer['kind'];
        let fromName: string, toName: string;
        let lmFrom: PlacePoint | null = null, lmTo: PlacePoint | null = null;
        let hb: { fromType: 'IATA' | 'ATLAS'; fromCode: string; toType: 'IATA' | 'ATLAS'; toCode: string } | null = null;
        const atlas = hotel.id.startsWith('HB-') ? hotel.id.replace('HB-', '') : null;

        if (day.type === 'arrival') {
          kind = 'arrival'; fromName = city.airportName; toName = hotel.name;
          lmFrom = airportPlace(city.airportCode); lmTo = hotelPoint(hotel);
          if (atlas) hb = { fromType: 'IATA', fromCode: city.airportCode, toType: 'ATLAS', toCode: atlas };
        } else if (day.type === 'departure') {
          kind = 'departure'; fromName = hotel.name; toName = city.airportName;
          lmFrom = hotelPoint(hotel); lmTo = airportPlace(city.airportCode);
          if (atlas) hb = { fromType: 'ATLAS', fromCode: atlas, toType: 'IATA', toCode: city.airportCode };
        } else if (day.type === 'transit' && destIdx > 0) {
          const prevHotel = itinerary.destinations[destIdx - 1]?.stay?.hotel;
          if (!prevHotel) return;
          kind = 'inter-city'; fromName = prevHotel.name; toName = hotel.name;
          lmFrom = hotelPoint(prevHotel); lmTo = hotelPoint(hotel);
        } else {
          return;
        }

        const candidates: Transfer[] = [];
        await Promise.allSettled([
          (async () => {
            if (!hbTransfersLive || !hb) return;
            const res = await searchTransfers({ ...hb, pickupDate: day.date, adults });
            if (res.source !== 'live') return;
            for (const t of res.transfers) candidates.push({
              id: t.id, kind, fromName, toName,
              vehicle: mapVehicle(t.vehicleKind),
              bagsAllowed: t.maxPax >= 4 ? 4 : t.maxPax,
              pricePaise: t.pricePaise,
              description: t.vehicleName,   // supplier names stay off agent screens
            });
          })(),
          (async () => {
            if (!lmLive || !lmFrom || !lmTo) return;
            const res = await quoteLeamigoLeg({ kind, from: lmFrom, to: lmTo, fromName, toName, pickupDate: day.date, passengers: pax, timeoutMs: 3_500 });
            candidates.push(...res.transfers);
          })(),
        ]);

        const best = pickDefault(candidates);
        if (best) picks.set(day.dayNo, best);
      } catch (e) {
        console.warn('[transfers] enrichment failed for day', day.dayNo, (e as Error)?.message ?? e);
      }
    }),
  );
  const done = deadline ? await Promise.race([all.then(() => true), sleep(deadline - Date.now()).then(() => false)]) : (await all, true);

  // Replace each day's placeholder transfer of the same kind with its live pick.
  for (const day of itinerary.days) {
    const best = picks.get(day.dayNo);
    if (!best) continue;
    day.inclusions = day.inclusions.map((inc) =>
      inc.kind === 'transfer' && inc.transfer.kind === best.kind ? { kind: 'transfer' as const, transfer: best } : inc,
    );
  }

  // Recompute totals since transfer prices changed
  const total = itineraryNetPaise(itinerary);
  itinerary.pricePaise = total;
  itinerary.pricePerAdultPaise = Math.round(total / adults);
  return { timedOut: !done };
}

function mapVehicle(kind: string): TransferVehicle {
  if (kind === 'PRIVATE_PREMIUM' || kind === 'LUXURY') return 'PRIVATE_PREMIUM';
  if (kind === 'PRIVATE' || kind === 'MINIBUS') return 'PRIVATE';
  return 'SHARED';
}
