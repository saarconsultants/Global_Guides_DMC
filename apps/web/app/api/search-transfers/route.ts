// POST /api/search-transfers — see comment in search-activities/route.ts for why this isn't a server action.
//
// Two suppliers, searched in parallel and merged:
//   • Hotelbeds — needs the airport IATA + the Hotelbeds hotel code (ATLAS).
//   • Leamigo   — needs coordinates for both ends: the airport's from
//                 lib/airport-coords, the hotel's from the supplier.
// Each runs only when it has what it needs; one failing never blocks the other.

import { NextResponse } from 'next/server';
import { getActor } from '@/lib/auth/ctx';
import { searchTransfers, isLive as hotelbedsIsLive, type HotelbedsTransfer } from '@gg/hotelbeds';
import type { Transfer, TransferVehicle } from '@/lib/itinerary/types';
import { airportPlace } from '@/lib/airport-coords';
import { quoteLeamigoLeg, hotelPoint, cityPoint, pickDefault, leamigoIsLive } from '@/lib/transfers/leamigo';
import { cityInfo, sampleTransferOptions } from '@/lib/itinerary/mock-inventory';
import { scaleTransfer, upBy } from '@/lib/itinerary/sell-view';
import { counsellorSellPcts } from '@/lib/search/sell-markups';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Some operators answer slowly and Leamigo keeps collecting for ~20s. Give them that long.
const LEAMIGO_TIMEOUT_MS = 25_000;

interface Body {
  kind: 'arrival' | 'departure' | 'inter-city';
  airportCode?: string;
  airportName?: string;
  cityCode?: string;                       // the day's city: its centre stands in for a hotel with no coordinates
  fromCityCode?: string;                   // inter-city only
  hotelAtlasCode?: string;                 // Hotelbeds hotel code (without HB-)
  hotel?: { name: string; address?: string; latitude?: number; longitude?: number };
  pickupDate: string;                      // YYYY-MM-DD
  pickupTime?: string;                     // HH:mm, from the attached flight when known
  adults: number;
  children?: number;
  /** Both set: a return journey (Transfers page). Routes only sold as a round trip appear only then. */
  returnDate?: string;
  returnTime?: string;
}

// `failed`: nothing came back because a supplier errored or none is connected, so the screen says
// "couldn't load" instead of "no rides on this route".
// `sample`: with no ride, the sample classes to plan with. `view` prices them all for this user.
const respond = (view: (t: Transfer) => Transfer, sample: Transfer[], all: Transfer[], live: boolean, warnings: Array<string | undefined>, failed = false) => NextResponse.json({
  ok: true,
  transfer: pickDefault(all.map(view)),
  alternatives: all.map(view),
  sample: all.length ? undefined : sample.map(view),
  source: live ? 'live' : 'mock',
  failed: all.length === 0 && (failed || (!hotelbedsIsLive('transfers') && !leamigoIsLive())),
  warning: warnings.filter(Boolean).join(' ') || (!hotelbedsIsLive('transfers') && !leamigoIsLive() ? 'Live transfer prices aren\u2019t connected.' : undefined),
});

export async function POST(req: Request) {
  // The proxy only checks that a cookie exists; this re-checks the user (removed staff, suspended agency).
  const actor = await getActor();
  if (!actor) return NextResponse.json({ ok: false, error: 'Your session has ended. Please sign in again.' }, { status: 401 });
  let input: Body;
  try { input = await req.json(); } catch { return NextResponse.json({ ok: false, error: 'Invalid JSON body' }, { status: 400 }); }
  const interCity = input?.kind === 'inter-city';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input?.pickupDate ?? '') || !['arrival', 'departure', 'inter-city'].includes(input?.kind)
    || (interCity ? !input.fromCityCode || !input.cityCode : !input.airportCode)) {
    return NextResponse.json({ ok: false, error: 'Missing route, date or transfer kind.' }, { status: 400 });
  }
  if (interCity && input.fromCityCode === input.cityCode) return NextResponse.json({ ok: false, error: 'Pick two different cities.' }, { status: 400 });
  const pax = (input.adults || 1) + (input.children ?? 0);
  const ret = /^\d{4}-\d{2}-\d{2}$/.test(input.returnDate ?? '') && /^\d{2}:\d{2}$/.test(input.returnTime ?? '')
    ? { returnDate: input.returnDate, returnTime: input.returnTime } : {};
  // Counsellors get customer-level prices only (lib/itinerary/sell-view).
  const pcts = await counsellorSellPcts(actor);
  const view = pcts ? (t: Transfer) => scaleTransfer(t, upBy(pcts.TRANSFER)) : (t: Transfer) => t;

  if (interCity) {
    const fromName = `${cityInfo(input.fromCityCode!).name} (City)`, toName = `${cityInfo(input.cityCode!).name} (City)`;
    const sample = sampleTransferOptions('inter-city', fromName, toName);
    const points = await Promise.all([cityPoint(input.fromCityCode), cityPoint(input.cityCode)]).catch((e) => { console.error('[search-transfers] city position', e?.message ?? e); return null; });
    if (!points) return respond(view, sample, [], false, ['Live transfer prices couldn\u2019t load.'], true);
    const [from, to] = points;
    if (!from || !to) return respond(view, sample, [], false, []);
    const res = await quoteLeamigoLeg({
      kind: 'inter-city', from, to, fromName, toName,
      pickupDate: input.pickupDate, pickupTime: input.pickupTime, passengers: pax, timeoutMs: LEAMIGO_TIMEOUT_MS, ...ret,
    });
    return respond(view, sample, [...res.transfers].sort((a, b) => a.pricePaise - b.pricePaise), res.live, [res.warning], !!res.failed);
  }

  const hotelName = input.hotel?.name || `${input.cityCode ? cityInfo(input.cityCode).name : 'City'} centre`;
  const arrival = input.kind === 'arrival';
  const airportName = input.airportName ?? input.airportCode!;
  const fromName = arrival ? airportName : hotelName;
  const toName = arrival ? hotelName : airportName;

  const hbTask = (async (): Promise<{ transfers: Transfer[]; live: boolean; warning?: string; failed?: boolean }> => {
    if (!input.hotelAtlasCode || ret.returnDate) return { transfers: [], live: false };
    const res = await searchTransfers({
      fromType: arrival ? 'IATA' : 'ATLAS', fromCode: arrival ? input.airportCode! : input.hotelAtlasCode,
      toType: arrival ? 'ATLAS' : 'IATA', toCode: arrival ? input.hotelAtlasCode : input.airportCode!,
      pickupDate: input.pickupDate, pickupTime: input.pickupTime, adults: input.adults || 1, children: input.children ?? 0, infants: 0,
    });
    return { transfers: res.transfers.map((t) => hbToApp(t, input.kind, fromName, toName)), live: res.source === 'live', warning: res.source === 'live' ? res.warning : undefined };
  })();

  const lmTask = (async () => {
    const airport = airportPlace(input.airportCode!);
    const hotel = (input.hotel ? hotelPoint({ ...input.hotel, name: hotelName }) : null) ?? await cityPoint(input.cityCode);
    if (!airport || !hotel) return { transfers: [] as Transfer[], live: false, warning: leamigoIsLive() && !hotel ? 'Skipped one transfer search: this hotel has no map position.' : undefined };
    return quoteLeamigoLeg({
      kind: input.kind, from: arrival ? airport : hotel, to: arrival ? hotel : airport,
      fromName, toName, pickupDate: input.pickupDate, pickupTime: input.pickupTime, passengers: pax, timeoutMs: LEAMIGO_TIMEOUT_MS, ...ret,
    });
  })();

  const [hb, lm] = await Promise.allSettled([hbTask, lmTask]);
  const parts = [hb, lm].map((r) => {
    if (r.status === 'fulfilled') return r.value;
    console.error('[search-transfers] supplier error', r.reason?.message ?? r.reason);
    return { transfers: [] as Transfer[], live: false, failed: true, warning: 'One transfer search couldn\u2019t load.' };
  });
  const all = parts.flatMap((p) => p.transfers).sort((a, b) => a.pricePaise - b.pricePaise);
  // Failed when every search that ran errored. A search that answered "no rides" is not a failure.
  const ran = parts.filter((p) => p.live || 'failed' in p && p.failed);
  return respond(view, sampleTransferOptions(input.kind, fromName, toName), all, parts.some((p) => p.live), parts.map((p) => p.warning), ran.length > 0 && ran.every((p) => 'failed' in p && p.failed));
}

function hbToApp(t: HotelbedsTransfer, kind: Transfer['kind'], fromName: string, toName: string): Transfer {
  const v: TransferVehicle =
    t.vehicleKind === 'PRIVATE_PREMIUM' || t.vehicleKind === 'LUXURY' ? 'PRIVATE_PREMIUM' :
    t.vehicleKind === 'PRIVATE' || t.vehicleKind === 'MINIBUS' ? 'PRIVATE' : 'SHARED';
  return {
    id: t.id, kind, fromName, toName, vehicle: v,
    bagsAllowed: t.maxPax >= 4 ? 4 : t.maxPax,
    pricePaise: t.pricePaise,
    description: t.vehicleName,
  };
}
