// POST /api/bookings/cancel-transfer { bookingId, reference, confirm? }
// Any Leamigo item: transfer, hourly rental or activity.
//   confirm=false → fee preview from Leamigo's cancellation policy (no change)
//   confirm=true  → cancel at Leamigo, refund (what was charged − penalty) to the wallet
// A test booking (Booking.isTest) was never charged, so it is never refunded.
// When Leamigo already shows the item as cancelled, the supplier call is skipped and the
// cancellation is just recorded and refunded. Owner and ops only (booking.cancel).

import { errSummary } from '@/lib/observability';
import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { routePermission } from '@/lib/auth/permissions';
import { db } from '@/lib/db/client';
import { transferCancellationPolicy, cancelTransferBooking, cancelChargePct, rentalCancellationPolicy, cancelRentalBooking, activityCancellationPolicy, cancelActivityBooking, leamigoBookingLive } from '@gg/leamigo';
import { productOf } from '@/lib/bookings/leamigo';
import type { SupplierItem } from '@/lib/bookings/confirm';
import { changeSupplierItems, announceCancellation, refundBase, feeChanged } from '@/lib/bookings/settle';
import { notifyPlatform } from '@/lib/email/notify';
import { hideSupplierNames } from '@/lib/labels';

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
    // Leamigo's UTC timeline when it sends one; otherwise the hour rules read on the safe side
    // (the pickup is local to the destination), so the preview is "up to" that fee.
    const product = productOf(entry);
    const policy = product === 'rental' ? await rentalCancellationPolicy(entry.reference!)
      : product === 'activity' ? await activityCancellationPolicy(entry.reference!)
      : await transferCancellationPolicy(entry.reference!);
    const { pct, estimate } = cancelChargePct(policy, entry.pickupDate, entry.pickupTime || '00:00');
    const feePaise = Math.round((entry.netPaise * pct) / 100);
    const refundPaise = booking.isTest ? 0 : Math.max(0, refundBase(entry) - feePaise);
    if (body?.confirm !== true) {
      return NextResponse.json({ ok: true, preview: true, feePaise, chargePct: pct, refundPaise, estimate, test: booking.isTest });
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
      // Leamigo reports the penalty and the supplier total in the same (supplier) minor units, so their
      // ratio needs no currency. Only an explicit zero refunds in full; an unreported penalty uses our estimate.
      const reported = res.penaltyMinor !== null && res.payableMinor ? Math.round(entry.netPaise * Math.min(1, res.penaltyMinor / res.payableMinor)) : null;
      finalFee = res.penaltyMinor === 0 ? 0 : Math.min(entry.netPaise, reported ?? feePaise);
    }

    const what = product === 'activity' ? 'Activity' : product === 'rental' ? 'Car with driver' : 'Transfer';
    const note = `${what} cancelled${cancelledThere ? ' at supplier' : ''} · ${entry.fromName}${product === 'activity' ? '' : ` → ${entry.toName}`} · ref ${entry.reference}`;
    let item: SupplierItem | undefined;
    let r: Awaited<ReturnType<typeof changeSupplierItems>>;
    try {
      r = await changeSupplierItems(booking.id, actor.agencyId, (fresh) => {
        const e = fresh.find((h) => h.supplier === 'LEAMIGO' && h.reference === reference);
        if (!e || e.status !== 'CONFIRMED') return null;
        item = e;
        e.status = 'CANCELLED';
        e.cancellation = { at: new Date().toISOString(), feePaise: finalFee, refundPaise: 0 };
        return { refunds: [{ item: e, amountPaise: Math.max(0, refundBase(e) - finalFee), note }] };
      }, { userId: actor.userId });
    } catch (e) {
      // Cancelled at the supplier but not recorded here: someone must fix the record and refund by hand.
      await notifyPlatform(`Cancellation not recorded · LM ${entry.reference}`, `Leamigo cancelled ${entry.reference} for booking ${booking.id} (agency ${actor.agencyId}, fee ${finalFee} paise), but saving the cancellation and the refund failed: ${errSummary(e)}`);
      throw e;
    }
    if (!r || !item) return NextResponse.json({ ok: false, error: 'This item was already updated. Reload to see where it stands.' }, { status: 409 });
    await announceCancellation(r, item, cancelledThere ? 'was cancelled by the supplier' : 'was cancelled');
    for (const p of ['/bookings', '/statement', '/proposals', '/leads', '/dashboard']) revalidatePath(p);
    return NextResponse.json({ ok: true, cancelled: true, feePaise: finalFee, refundPaise: r.refundedPaise, released: r.released, test: booking.isTest });
  } catch (e: any) {
    console.error('[cancel-transfer]', errSummary(e));
    // Adapter errors are already plain sentences; anything else (database, bug) gets a fixed one.
    return NextResponse.json({ ok: false, error: e?.name === 'LeamigoError' ? hideSupplierNames(e.message) : 'Cancellation failed. Try again, or contact support.' }, { status: 502 });
  }
}
