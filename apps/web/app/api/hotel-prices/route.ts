// POST /api/hotel-prices — late Unifystays prices for a hotel list already on screen.
// Body: { searchIds: string[], checkIn, checkOut }. The hotels page asks every few seconds until done.

import { NextResponse } from 'next/server';
import { getActor } from '@/lib/auth/ctx';
import { unifyLatePrices } from '@/lib/hotels/unifystays';
import { counsellorSellPcts } from '@/lib/search/sell-markups';
import { upBy } from '@/lib/itinerary/sell-view';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[A-Za-z0-9_-]{1,120}$/;

export async function POST(req: Request) {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ ok: false, error: 'Please sign in.' }, { status: 401 });
  const b = await req.json().catch(() => null);
  const ids: unknown = b?.searchIds;
  if (!Array.isArray(ids) || !ids.length || ids.length > 3 || !ids.every((i) => typeof i === 'string' && ID.test(i)) || !ISO.test(b?.checkIn ?? '') || !ISO.test(b?.checkOut ?? '')) {
    return NextResponse.json({ ok: false, error: 'Bad request.' }, { status: 400 });
  }
  try {
    const r = await unifyLatePrices(ids as string[], b.checkIn, b.checkOut);
    // Counsellors get customer-level prices only (lib/itinerary/sell-view).
    const pcts = await counsellorSellPcts(actor);
    const up = pcts ? upBy(pcts.HOTEL) : null;
    return NextResponse.json({ ok: true, done: r.done, prices: up ? r.prices.map((p) => ({ ...p, pricePerNightPaise: up(p.pricePerNightPaise) })) : r.prices });
  } catch {
    return NextResponse.json({ ok: true, done: true, prices: [] });
  }
}
