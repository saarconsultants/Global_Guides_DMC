// POST /api/bookings/cancel-transfer { bookingId, reference, confirm? }
// Any Leamigo item: transfer, hourly rental or activity.
//   confirm=false → fee preview from Leamigo's cancellation policy (no change)
//   confirm=true  → cancel at Leamigo, refund (what was charged − penalty) to the wallet
// When Leamigo already shows the item as cancelled, the supplier call is skipped and the
// cancellation is just recorded and refunded. Owner and ops only (booking.cancel).

import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { routePermission } from '@/lib/auth/permissions';
import { db } from '@/lib/db/client';
import { transferCancellationPolicy, cancelTransferBooking, chargePctNow, rentalCancellationPolicy, cancelRentalBooking, activityCancellationPolicy, cancelActivityBooking, leamigoBookingLive } from '@gg/leamigo';
import { productOf } from '@/lib/bookings/leamigo';
import type { SupplierItem } from '@/lib/bookings/confirm';
import { changeSupplierItems, announceCancellation, refundBase, feeChanged } from '@/lib/bookings/settle';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export async function POST(req: Request) {
  const actor = await routePermission('booking.cancel');
  if (actor instanceof Response) return actor;
  const body = await req.json().catch(() => ({}));
  const booking = await db.booking.findFirst({ where: { id: String(body?.bookingId ?? ''), agencyId: actor.agencyId }, select: { id: true, isTest: true, supplierJson: true } });
  if (!booking?.supplierJson) return NextResponse.json({ ok: false, error: 'Booking not found.' }, { status: 404 });
  const items = JSON.parse(booking.supplierJson) as SupplierItem[];
  const reference = String(body?.reference ?? '');
  const entry = items.find((h) => h.supplier === 'LEAMIGO' && h.reference === reference);
  if (!entry || entry.supplier !== 'LEAMIGO' || entry.status !== 'CONFIRMED') return NextResponse.json({ ok: false, error: 'No active transfer booking with that reference.' }, { status: 404 });

  try {
    // Pickup is local to the destination; Leamigo rules are in hours, so a
    // few hours of timezone slack only matters right at a rule boundary.
    const product = productOf(entry);
    const pickupAt = new Date(`${entry.pickupDate}T${entry.pickupTime || '09:00'}:00Z`);
    const policy = product === 'rental' ? await rentalCancellationPolicy(entry.reference!)
      : product === 'activity' ? { freeCancellation: false, ...(await activityCancellationPolicy(entry.reference!)) }
      : await transferCancellationPolicy(entry.reference!);
    const pct = chargePctNow(policy, pickupAt);
    const feePaise = Math.round((entry.netPaise * pct) / 100);
    const refundPaise = booking.isTest ? 0 : Math.max(0, refundBase(entry) - feePaise);
    if (body?.confirm !== true) {
      return NextResponse.json({ ok: true, preview: true, feePaise, chargePct: pct, refundPaise, estimate: true, test: booking.isTest });
    }
    const changed = feeChanged(body?.expectedFeePaise, feePaise, refundPaise);
    if (changed) return NextResponse.json(changed, { status: 409 });

    // Already cancelled at Leamigo (by the supplier or in its portal): record it, don't cancel twice.
    const live = await leamigoBookingLive(product, entry.reference!).catch(() => null);
    const cancelledThere = !!live && /cancel/i.test(`${live.status} ${live.serviceStatus ?? ''}`);
    let finalFee = feePaise;
    if (!cancelledThere) {
      const res = product === 'rental' ? await cancelRentalBooking(entry.reference!)
        : product === 'activity' ? await cancelActivityBooking(entry.reference!)
        : await cancelTransferBooking(entry.reference!);
      if (res.status !== 'cancelled') return NextResponse.json({ ok: false, error: `The supplier returned status ${res.status || 'unknown'}, so it was not cancelled.` }, { status: 502 });
      // Leamigo reports its penalty in supplier currency; when it charges nothing,
      // refund in full even if our local policy estimate said otherwise.
      if (res.penaltyMinor === 0) finalFee = 0;
    }

    const what = product === 'activity' ? 'Activity' : product === 'rental' ? 'Car with driver' : 'Transfer';
    const note = `${what} cancelled${cancelledThere ? ' at supplier' : ''} · ${entry.fromName}${product === 'activity' ? '' : ` → ${entry.toName}`} · ref ${entry.reference}`;
    let item: SupplierItem | undefined;
    const r = await changeSupplierItems(booking.id, actor.agencyId, (fresh) => {
      const e = fresh.find((h) => h.supplier === 'LEAMIGO' && h.reference === reference);
      if (!e || e.status !== 'CONFIRMED') return null;
      item = e;
      e.status = 'CANCELLED';
      e.cancellation = { at: new Date().toISOString(), feePaise: finalFee, refundPaise: 0 };
      return { refunds: [{ item: e, amountPaise: Math.max(0, refundBase(e) - finalFee), note }] };
    }, { userId: actor.userId });
    if (!r || !item) return NextResponse.json({ ok: false, error: 'This item was already updated. Reload to see where it stands.' }, { status: 409 });
    await announceCancellation(r, item, cancelledThere ? 'was cancelled by the supplier' : 'was cancelled');
    for (const p of ['/bookings', '/statement', '/proposals', '/leads', '/dashboard']) revalidatePath(p);
    return NextResponse.json({ ok: true, cancelled: true, feePaise: finalFee, refundPaise: r.refundedPaise, released: r.released, test: booking.isTest });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message ?? 'Cancellation failed.' }, { status: 502 });
  }
}
