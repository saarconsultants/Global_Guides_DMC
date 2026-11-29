// POST /api/search-hotels — see comment in search-activities/route.ts for why this isn't a server action.

import { errSummary } from '@/lib/observability';
import { NextResponse } from 'next/server';
import { getActor } from '@/lib/auth/ctx';
import { searchLiveHotels } from '@/lib/hotels/live';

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
}

export async function POST(req: Request) {
  // The proxy only checks that a cookie exists; this re-checks the user (removed staff, suspended agency).
  if (!(await getActor())) return NextResponse.json({ ok: false, error: 'Your session has ended. Please sign in again.' }, { status: 401 });
  let input: Body;
  try { input = await req.json(); } catch { return NextResponse.json({ ok: false, error: 'Invalid JSON body' }, { status: 400 }); }

  try {
    const res = await searchLiveHotels({ ...input, rooms: input.rooms.map((r) => ({ adults: r.adults, children: r.children ?? 0, childAges: r.childAges })), nationality: input.nationality, includeUnpriced: input.includeUnpriced === true });
    return NextResponse.json({
      ok: true,
      hotels: res.hotels,
      source: res.source,
      warning: res.warning,
    });
  } catch (e: any) {
    console.error('[search-hotels]', errSummary(e));
    return NextResponse.json({ ok: false, error: 'Live hotel prices could not load. Try again in a minute.' });
  }
}

