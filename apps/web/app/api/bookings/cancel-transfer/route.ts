// POST /api/bookings/cancel-transfer { bookingId, reference, confirm? }
// Any Leamigo item: transfer, hourly rental or activity.
//   confirm=false → fee preview from Leamigo's cancellation policy (no change)
//   confirm=true  → cancel at Leamigo, refund (transfer net − penalty) to the wallet
// A test booking (Booking.isTest) was never charged, so it is never refunded.

import { errSummary } from '@/lib/observability';
import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { requireAgency } from '@/lib/auth/ctx';
import { db } from '@/lib/db/client';
import { transferCancellationPolicy, cancelTransferBooking, cancelChargePct, rentalCancellationPolicy, cancelRentalBooking, activityCancellationPolicy, cancelActivityBooking } from '@gg/leamigo';
import { productOf } from '@/lib/bookings/leamigo';
import type { SupplierItem } from '@/lib/bookings/confirm';
import { notifyPlatform } from '@/lib/email/notify';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export async function POST(req: Request) {
  const actor = await requireAgency();
  const body = await req.json().catch(() => ({}));
  const booking = await db.booking.findFirst({ where: { id: String(body?.bookingId ?? ''), agencyId: actor.agencyId }, include: { proposal: true } });
  if (!booking?.supplierJson) return NextResponse.json({ ok: false, error: 'Booking not found.' }, { status: 404 });
  const items = JSON.parse(booking.supplierJson) as SupplierItem[];
  const entry = items.find((h) => h.supplier === 'LEAMIGO' && h.reference === body?.reference);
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
    if (body?.confirm !== true) {
      return NextResponse.json({ ok: true, preview: true, feePaise, chargePct: pct, estimate, refundPaise: booking.isTest ? 0 : entry.netPaise - feePaise });
    }

    const res = product === 'rental' ? await cancelRentalBooking(entry.reference!)
      : product === 'activity' ? await cancelActivityBooking(entry.reference!)
      : await cancelTransferBooking(entry.reference!);
    if (res.status !== 'cancelled') return NextResponse.json({ ok: false, error: `Leamigo returned status ${res.status || 'unknown'} — not cancelled.` }, { status: 502 });

    // Leamigo reports the penalty and the supplier total in the same (supplier) minor units, so their
    // ratio needs no currency. Only an explicit zero refunds in full; an unreported penalty uses our estimate.
    const reported = res.penaltyMinor !== null && res.payableMinor ? Math.round(entry.netPaise * Math.min(1, res.penaltyMinor / res.payableMinor)) : null;
    const finalFee = res.penaltyMinor === 0 ? 0 : Math.min(entry.netPaise, reported ?? feePaise);
    const refundPaise = booking.isTest ? 0 : Math.max(0, entry.netPaise - finalFee);
    entry.status = 'CANCELLED';
    entry.cancellation = { at: new Date().toISOString(), feePaise: finalFee, refundPaise };
    const allCancelled = items.every((h) => h.status !== 'CONFIRMED' && h.status !== 'PENDING');

    try {
      await db.$transaction(async (tx) => {
        await tx.booking.update({ where: { id: booking.id }, data: { supplierJson: JSON.stringify(items), ...(allCancelled ? { status: 'CANCELLED' } : {}) } });
        if (refundPaise > 0) {
          await tx.agency.update({ where: { id: actor.agencyId }, data: { walletPaise: { increment: BigInt(refundPaise) } } });
          await tx.walletTxn.create({ data: { agencyId: actor.agencyId, type: 'REFUND', amountPaise: BigInt(refundPaise), ref: booking.proposal.code, note: `${product === 'activity' ? 'Activity' : product === 'rental' ? 'Car with driver' : 'Transfer'} cancelled · ${entry.fromName}${product === 'activity' ? '' : ` → ${entry.toName}`} · LM ${entry.reference}` } });
        }
      });
    } catch (e) {
      // Cancelled at the supplier but not recorded here: someone must fix the record and refund by hand.
      await notifyPlatform(`Cancellation not recorded · ${booking.proposal.code}`, `Leamigo cancelled ${entry.reference} for booking ${booking.id} (agency ${actor.agencyId}), but saving the cancellation and the refund of ${refundPaise} paise failed: ${errSummary(e)}`);
      throw e;
    }
    for (const p of ['/bookings', '/statement']) revalidatePath(p);
    return NextResponse.json({ ok: true, cancelled: true, feePaise: finalFee, refundPaise });
  } catch (e: any) {
    console.error('[cancel-transfer]', errSummary(e));
    // Adapter errors are already plain sentences; anything else (database, bug) gets a fixed one.
    return NextResponse.json({ ok: false, error: e?.name === 'LeamigoError' ? e.message : 'Cancellation failed. Try again, or contact support.' }, { status: 502 });
  }
}
