// POST /api/search-hotels — see comment in search-activities/route.ts for why this isn't a server action.

import { NextResponse } from 'next/server';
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
  let input: Body;
  try { input = await req.json(); } catch { return NextResponse.json({ ok: false, error: 'Invalid JSON body' }, { status: 400 }); }

  if (!input || typeof input.cityCode !== 'string' || !Array.isArray(input.rooms) || input.rooms.length === 0) {
    return NextResponse.json({ ok: false, error: 'Pick a city, dates and at least one room.' }, { status: 400 });
  }
  try {
    // Only the named fields reach the supplier search (no market / star / speed overrides from the browser).
    const res = await searchLiveHotels({
      cityCode: input.cityCode, checkIn: String(input.checkIn ?? ''), checkOut: String(input.checkOut ?? ''),
      rooms: input.rooms.slice(0, 8).map((r) => {
        const children = Math.min(4, Math.max(0, Math.floor(Number(r?.children) || 0)));
        return {
          adults: Math.min(9, Math.max(1, Math.floor(Number(r?.adults) || 1))),
          children,
          childAges: Array.isArray(r?.childAges) ? r.childAges.slice(0, children).map((a) => Math.min(17, Math.max(0, Math.floor(Number(a) || 0)))) : undefined,
        };
      }),
      nationality: typeof input.nationality === 'string' ? input.nationality : undefined,
      includeUnpriced: input.includeUnpriced === true,
    });
    return NextResponse.json({
      ok: true,
      hotels: res.hotels,
      source: res.source,
      warning: res.warning,
    });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message ?? e) });
  }
}

