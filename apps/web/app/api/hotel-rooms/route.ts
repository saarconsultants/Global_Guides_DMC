// POST /api/hotel-rooms — a Unifystays hotel's live room offers, fetched when the
// agent opens Change room (Unifystays search gives one price per hotel, not rooms).

import { NextResponse } from 'next/server';
import { getActor } from '@/lib/auth/ctx';
import type { Hotel } from '@/lib/itinerary/types';
import { unifyIsLive, unifyRoomOptions, UNIFY_PREFIX } from '@/lib/hotels/unifystays';
import { hideSupplierNames } from '@/lib/labels';
import { scaleHotel, upBy } from '@/lib/itinerary/sell-view';
import { counsellorSellPcts } from '@/lib/search/sell-markups';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export async function POST(req: Request) {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ ok: false, error: 'Please sign in.' }, { status: 401 });
  const b = await req.json().catch(() => null);
  const hotelId = String(b?.hotelId ?? '');
  const rooms = Array.isArray(b?.rooms) ? b.rooms.slice(0, 8).map((r: any) => ({ adults: Math.max(1, Number(r?.adults) || 1), children: Math.max(0, Number(r?.children) || 0), childAges: Array.isArray(r?.childAges) ? r.childAges.map(Number) : undefined })) : [];
  if (!hotelId.startsWith(UNIFY_PREFIX) || !ISO.test(b?.checkIn ?? '') || !ISO.test(b?.checkOut ?? '') || !rooms.length) {
    return NextResponse.json({ ok: false, error: 'Missing hotel, dates or rooms.' }, { status: 400 });
  }
  if (!unifyIsLive()) return NextResponse.json({ ok: false, error: 'Live room prices aren\u2019t available right now.' }, { status: 503 });
  try {
    const res = await unifyRoomOptions(hotelId, { checkIn: b.checkIn, checkOut: b.checkOut, rooms, nationality: b.nationality });
    // Counsellors get customer-level prices only (lib/itinerary/sell-view).
    const pcts = await counsellorSellPcts(actor);
    const options = pcts ? scaleHotel({ roomOptions: res.options } as Hotel, upBy(pcts.HOTEL)).roomOptions! : res.options;
    return NextResponse.json({ ok: true, ...res, options });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: hideSupplierNames(e?.message ?? 'Rooms could not load.') }, { status: 502 });
  }
}
