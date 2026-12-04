// POST /api/search-hotels — see comment in search-activities/route.ts for why this isn't a server action.

import { errSummary } from '@/lib/observability';
import { NextResponse } from 'next/server';
import { getActor } from '@/lib/auth/ctx';
import type { Hotel } from '@/lib/itinerary/types';
import { searchLiveHotels } from '@/lib/hotels/live';
import { MAX_ROOMS } from '@/lib/hotels/occupancy';
import { hotelsForCity } from '@/lib/itinerary/mock-inventory';
import { scaleHotel, upBy } from '@/lib/itinerary/sell-view';
import { counsellorSellPcts } from '@/lib/search/sell-markups';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

interface Body {
  cityCode: string;
  checkIn: string;
  checkOut: string;
  rooms: Array<{ adults: number; children?: number; childAges?: number[] }>;
  nationality?: string;
  includeUnpriced?: boolean;
  /** Answer after a short price wait and return pendingSearchIds for /api/hotel-prices (needs includeUnpriced). */
  progressive?: boolean;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export async function POST(req: Request) {
  // The proxy only checks that a cookie exists; this re-checks the user (removed staff, suspended agency).
  const actor = await getActor();
  if (!actor) return NextResponse.json({ ok: false, error: 'Your session has ended. Please sign in again.' }, { status: 401 });
  let input: Body;
  try { input = await req.json(); } catch { return NextResponse.json({ ok: false, error: 'Invalid JSON body' }, { status: 400 }); }
  if (typeof input?.cityCode !== 'string' || !ISO.test(input.checkIn ?? '') || !ISO.test(input.checkOut ?? '')
    || !Array.isArray(input.rooms) || !input.rooms.length || input.rooms.length > MAX_ROOMS) {
    return NextResponse.json({ ok: false, error: 'Missing city, dates or rooms.' }, { status: 400 });
  }

  try {
    // Only the named fields reach the supplier search (no market / star / speed overrides from the browser).
    const res = await searchLiveHotels({
      cityCode: input.cityCode, checkIn: input.checkIn, checkOut: input.checkOut,
      rooms: input.rooms.map((r) => {
        const children = Math.min(4, Math.max(0, Math.floor(Number(r?.children) || 0)));
        return {
          adults: Math.min(9, Math.max(1, Math.floor(Number(r?.adults) || 1))),
          children,
          childAges: Array.isArray(r?.childAges) ? r.childAges.slice(0, children).map((a) => Math.min(17, Math.max(0, Math.floor(Number(a) || 0)))) : undefined,
        };
      }),
      nationality: typeof input.nationality === 'string' ? input.nationality : undefined,
      includeUnpriced: input.includeUnpriced === true,
      ...(input.progressive === true && input.includeUnpriced === true ? { priceWaitMs: 3_000 } : {}),
    });
    // Counsellors get customer-level prices only (lib/itinerary/sell-view), sample hotels included.
    const pcts = await counsellorSellPcts(actor);
    const view = pcts ? (h: Hotel) => scaleHotel(h, upBy(pcts.HOTEL)) : (h: Hotel) => h;
    return NextResponse.json({
      ok: true,
      hotels: res.hotels.map(view),
      // No live rates: the sample hotels to plan with, priced for this user like everything else.
      sample: res.source === 'live' ? undefined : hotelsForCity(input.cityCode, input.rooms?.length).map(view),
      source: res.source,
      warning: res.warning,
      pendingSearchIds: res.source === 'live' ? res.pendingSearchIds : undefined,
    });
  } catch (e: any) {
    console.error('[search-hotels]', errSummary(e));
    return NextResponse.json({ ok: false, error: 'Live hotel prices could not load. Try again in a minute.' });
  }
}

