// POST /api/bookings/hotel-status { bookingId, reference?, key? } — ask Unifystays where a pending
// hotel booking stands and record it (see lib/bookings/status-check.ts). `key` is the row's
// Idempotency-Key, for a row whose booking reference was never received. Owner and ops only.

import { errSummary } from '@/lib/observability';
import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { routePermission } from '@/lib/auth/permissions';
import { db } from '@/lib/db/client';
import { checkUnifyItem } from '@/lib/bookings/status-check';
import type { SupplierItem } from '@/lib/bookings/confirm';
import { hideSupplierNames } from '@/lib/labels';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const actor = await routePermission('booking.create');
  if (actor instanceof Response) return actor;
  const body = await req.json().catch(() => ({}));
  const booking = await db.booking.findFirst({ where: { id: String(body?.bookingId ?? ''), agencyId: actor.agencyId }, select: { id: true, supplierJson: true } });
  if (!booking?.supplierJson) return NextResponse.json({ ok: false, error: 'Booking not found.' }, { status: 404 });
  const reference = typeof body?.reference === 'string' && body.reference ? body.reference : undefined;
  const key = typeof body?.key === 'string' && body.key ? body.key : undefined;
  try {
    const r = await checkUnifyItem(booking.id, actor.agencyId, { reference, key }, actor.userId, JSON.parse(booking.supplierJson) as SupplierItem[]);
    if (!r.ok) return NextResponse.json({ ok: false, error: r.error }, { status: r.httpStatus });
    for (const p of ['/bookings', '/statement', '/proposals', '/leads', '/dashboard']) revalidatePath(p);
    return NextResponse.json(r);
  } catch (e: any) {
    console.error('[hotel-status]', errSummary(e));
    return NextResponse.json({ ok: false, error: e?.name === 'UnifyError' ? hideSupplierNames(e.message) : 'Status check failed. Try again in a minute.' }, { status: 502 });
  }
}
