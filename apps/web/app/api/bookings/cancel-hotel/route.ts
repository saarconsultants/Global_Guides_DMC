// POST /api/bookings/cancel-hotel { bookingId, reference, confirm? }
//   confirm=false → cancellation fee preview (Hotelbeds SIMULATION / Unifystays quote, no change)
//   confirm=true  → cancel at the supplier, refund (what was charged − fee) to the wallet
// A test booking (Booking.isTest) was never charged, so it is never refunded.
// Owner and ops only (booking.cancel). Every write goes through changeSupplierItems (compare-and-swap,
// refund claimed once), so parallel requests can never refund twice.

import { errSummary } from '@/lib/observability';
import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { routePermission } from '@/lib/auth/permissions';
import { db } from '@/lib/db/client';
import { simulateCancellation, cancelBooking, toInrPaise } from '@gg/hotelbeds';
import { cancellationQuote, cancelBooking as unifyCancel, waitForBooking, bookingStatus } from '@gg/unifystays';
import type { SupplierItem } from '@/lib/bookings/confirm';
import type { SupplierUnifyBooking } from '@/lib/bookings/unifystays';
import { changeSupplierItems, announceCancellation, refundBase, feeChanged, type ChangeResult } from '@/lib/bookings/settle';
import { notifyPlatform } from '@/lib/email/notify';
import { hideSupplierNames } from '@/lib/labels';

/** Adapter errors are plain sentences; anything else (database, bug) gets a fixed one. */
function failure(e: any) {
  console.error('[cancel-hotel]', errSummary(e));
  const plain = e?.name === 'UnifyError' || e?.name === 'HotelbedsHttpError' || e?.name === 'HotelbedsBookingError';
  return NextResponse.json({ ok: false, error: plain ? hideSupplierNames(e.message) : 'Cancellation failed. Try again, or contact support.' }, { status: 502 });
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const ALREADY = 'This item was already updated. Reload to see where it stands.';
const REVALIDATE = ['/bookings', '/statement', '/proposals', '/leads', '/dashboard'];

export async function POST(req: Request) {
  const actor = await routePermission('booking.cancel');
  if (actor instanceof Response) return actor;
  const body = await req.json().catch(() => ({}));
  const booking = await db.booking.findFirst({ where: { id: String(body?.bookingId ?? ''), agencyId: actor.agencyId }, select: { id: true, isTest: true, supplierJson: true } });
  if (!booking?.supplierJson) return NextResponse.json({ ok: false, error: 'Booking not found.' }, { status: 404 });
  const hotels = JSON.parse(booking.supplierJson) as SupplierItem[];
  const reference = String(body?.reference ?? '');
  const found = hotels.find((h) => (h.supplier === 'HOTELBEDS' || h.supplier === 'UNIFYSTAYS') && h.reference === reference);
  if (!found || found.status !== 'CONFIRMED') return NextResponse.json({ ok: false, error: 'No active hotel booking with that reference.' }, { status: 404 });
  const ctx = { bookingId: booking.id, agencyId: actor.agencyId, userId: actor.userId, isTest: booking.isTest, confirm: body?.confirm === true, expectedFeePaise: body?.expectedFeePaise };
  if (found.supplier === 'UNIFYSTAYS') return cancelUnify(found, ctx);
  if (found.supplier !== 'HOTELBEDS') return NextResponse.json({ ok: false, error: 'Not a hotel booking.' }, { status: 404 });
  const entry = found;

  try {
    const sim = await simulateCancellation(entry.reference!);
    const feePaise = Math.min(entry.netPaise, await toInrPaise(sim.feeAmount, sim.currency));
    const refundPaise = booking.isTest ? 0 : Math.max(0, refundBase(entry) - feePaise);
    if (!ctx.confirm) {
      return NextResponse.json({ ok: true, preview: true, feePaise, feeAmount: sim.feeAmount, currency: sim.currency, refundPaise, test: booking.isTest });
    }
    const changed = feeChanged(ctx.expectedFeePaise, feePaise, refundPaise);
    if (changed) return NextResponse.json(changed, { status: 409 });

    const res = await cancelBooking(entry.reference!);
    if (res.status !== 'CANCELLED') return NextResponse.json({ ok: false, error: `The supplier returned status ${res.status || 'unknown'}, so it was not cancelled.` }, { status: 502 });
    return finish(ctx, 'HOTELBEDS', entry.reference!, feePaise, `Hotel cancelled · ${entry.hotelName} · ref ${entry.reference}`, res.cancellationReference);
  } catch (e: any) {
    return failure(e);
  }
}

interface Ctx { bookingId: string; agencyId: string; userId: string; isTest: boolean; confirm: boolean; expectedFeePaise?: unknown }

/** Record a supplier-confirmed cancellation and refund it, once. */
async function finish(ctx: Ctx, supplier: 'HOTELBEDS' | 'UNIFYSTAYS', reference: string, feePaise: number, note: string, cancellationReference?: string, unifyStatus?: string) {
  let item: SupplierItem | undefined;
  let r: ChangeResult | null;
  try {
    r = await changeSupplierItems(ctx.bookingId, ctx.agencyId, (items) => {
      const e = items.find((h) => h.supplier === supplier && h.reference === reference);
      if (!e || e.status !== 'CONFIRMED') return null;
      item = e;
      e.status = 'CANCELLED';
      if (e.supplier === 'UNIFYSTAYS') { e.unifyStatus = unifyStatus ?? 'CANCELLED'; delete e.cancelFeePaise; }
      e.cancellation = { at: new Date().toISOString(), feePaise, refundPaise: 0, ...(cancellationReference ? { reference: cancellationReference } : {}) };
      return { refunds: [{ item: e, amountPaise: Math.max(0, refundBase(e) - feePaise), note }] };
    }, { userId: ctx.userId });
  } catch (e) {
    // The supplier cancelled but saving the cancellation and refund failed: a person must finish it.
    await notifyPlatform(`Cancellation not recorded · ${supplier} ${reference}`, `Booking ${ctx.bookingId} · agency ${ctx.agencyId} · ${supplier} ref ${reference}: the supplier cancelled (fee ${feePaise} paise), but saving the cancellation and refund failed: ${errSummary(e)}`);
    throw e;
  }
  if (!r || !item) return NextResponse.json({ ok: false, error: ALREADY }, { status: 409 });
  await announceCancellation(r, item);
  for (const p of REVALIDATE) revalidatePath(p);
  return NextResponse.json({ ok: true, cancelled: true, feePaise, refundPaise: r.refundedPaise, released: r.released, test: ctx.isTest });
}

/** Save one field on a still-confirmed Unifystays row (no refund). False when the row moved on. */
async function patchUnify(ctx: Ctx, reference: string, patch: (e: SupplierUnifyBooking) => void): Promise<ChangeResult | null> {
  return changeSupplierItems(ctx.bookingId, ctx.agencyId, (items) => {
    const e = items.find((h) => h.supplier === 'UNIFYSTAYS' && h.reference === reference);
    if (!e || e.supplier !== 'UNIFYSTAYS' || e.status !== 'CONFIRMED') return null;
    patch(e);
    return {};
  }, { userId: ctx.userId });
}

/** Unifystays: quote (never treat an unknown fee as zero) → cancel with an Idempotency-Key → refund once CANCELLED. */
async function cancelUnify(entry: SupplierUnifyBooking, ctx: Ctx) {
  const ref = entry.reference!;
  const note = `Hotel cancelled · ${entry.hotelName} · ref ${ref}`;
  try {
    // A cancellation sent earlier that the supplier was still finishing: look first, never send it twice.
    if (entry.cancelFeePaise !== undefined) {
      const s = await bookingStatus(ref);
      if (s.status === 'CANCELLED') return finish(ctx, 'UNIFYSTAYS', ref, entry.cancelFeePaise, note, undefined, s.status);
      if (s.status === 'CANCELLATION_PENDING') return NextResponse.json({ ok: false, error: 'The supplier is still cancelling this booking. Try again in a few minutes; the refund is made once it is cancelled.' }, { status: 409 });
      await patchUnify(ctx, ref, (e) => { delete e.cancelFeePaise; e.unifyStatus = s.status; });
    }

    const quote = await cancellationQuote(ref);
    if (!quote.cancellable) return NextResponse.json({ ok: false, error: 'The supplier says this booking can no longer be cancelled.' }, { status: 409 });
    if (quote.penaltyPaise === null) return NextResponse.json({ ok: false, error: 'The supplier could not say what cancelling would cost. Contact Global Guides before cancelling.' }, { status: 409 });
    const feePaise = Math.min(entry.netPaise, quote.penaltyPaise);
    const refundPaise = ctx.isTest ? 0 : Math.max(0, refundBase(entry) - feePaise);
    if (!ctx.confirm) return NextResponse.json({ ok: true, preview: true, feePaise, refundPaise, test: ctx.isTest });
    const changed = feeChanged(ctx.expectedFeePaise, feePaise, refundPaise);
    if (changed) return NextResponse.json(changed, { status: 409 });

    // Keep the fee before sending, so a cancellation the supplier finishes later can still be refunded.
    if (!(await patchUnify(ctx, ref, (e) => { e.cancelFeePaise = feePaise; }))) return NextResponse.json({ ok: false, error: ALREADY }, { status: 409 });
    let s = await unifyCancel(ref, quote.quoteId, `cancel-${ref}`);
    if (!s.isTerminal) s = await waitForBooking(ref, Date.now() + 25_000).catch(() => s);
    if (s.status !== 'CANCELLED') {
      await patchUnify(ctx, ref, (e) => { e.unifyStatus = s.status; });
      return NextResponse.json({ ok: false, error: s.status === 'CANCELLATION_PENDING' ? 'Cancellation sent and still pending with the supplier. Press Cancel again in a few minutes to finish it; the refund is made once it is cancelled.' : `The supplier returned status ${s.status || 'unknown'}, so it was not cancelled.` }, { status: 502 });
    }
    return finish(ctx, 'UNIFYSTAYS', ref, feePaise, note, undefined, s.status);
  } catch (e: any) {
    return failure(e);
  }
}
