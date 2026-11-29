// POST /api/bookings/hotel-status { bookingId, reference? , key? } — ask Unifystays where a pending
// hotel booking stands and record it (by booking reference, or by idempotency key when the booking
// call's answer was lost). A booking that failed after it was paid for is refunded to the wallet once.

import { errSummary } from '@/lib/observability';
import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { requireAgency } from '@/lib/auth/ctx';
import { db } from '@/lib/db/client';
import { refreshUnifyBooking } from '@/lib/bookings/unifystays';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const actor = await requireAgency();
  const body = await req.json().catch(() => ({}));
  const bookingId = String(body?.bookingId ?? '');
  // Ownership: only this agency's bookings.
  if (!(await db.booking.findFirst({ where: { id: bookingId, agencyId: actor.agencyId }, select: { id: true } }))) {
    return NextResponse.json({ ok: false, error: 'Booking not found.' }, { status: 404 });
  }
  try {
    const r = await refreshUnifyBooking(bookingId, { reference: typeof body?.reference === 'string' && body.reference ? body.reference : undefined, key: typeof body?.key === 'string' ? body.key : undefined });
    if (!r.ok) return NextResponse.json(r, { status: 404 });
    for (const p of ['/bookings', '/statement']) revalidatePath(p);
    return NextResponse.json(r);
  } catch (e: any) {
    console.error('[hotel-status]', errSummary(e));
    return NextResponse.json({ ok: false, error: e?.name === 'UnifyError' ? e.message : 'Status check failed. Try again in a minute.' }, { status: 502 });
  }
}
