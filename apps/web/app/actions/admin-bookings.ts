'use server';
// Platform staff settle booking items the app could not settle by itself (Admin › Bookings):
// a supplier that never answered (PENDING), or an old failed item that was never refunded.
// Every change goes through changeSupplierItems (compare-and-swap, refund claimed once) and is
// written to the admin audit log.

import { revalidatePath } from 'next/cache';
import { db } from '@/lib/db/client';
import { requireSuperAdmin } from '@/lib/auth/ctx';
import { adminAudit } from '@/lib/db/audit';
import { emitNotification } from '@/lib/db/notifications';
import { notifyStaff } from '@/lib/email/notify';
import { changeSupplierItems, refundBase, itemLabel, announceCancellation, stillBooking } from '@/lib/bookings/settle';
import type { SupplierItem } from '@/lib/bookings/confirm';
import { leamigoBookingLive } from '@gg/leamigo';
import { productOf } from '@/lib/bookings/leamigo';

export type SettleOutcome = 'BOOKED' | 'NOT_BOOKED' | 'REFUND_FAILED';
export type SettleResult = { ok: true; message: string } | { ok: false; error: string };

export async function settleItemAction(bookingId: string, index: number, formData: FormData): Promise<SettleResult> {
  const actor = await requireSuperAdmin();
  if (actor.impersonating) return { ok: false, error: 'Stop viewing as an agency first.' };
  const outcome = String(formData.get('outcome') ?? '') as SettleOutcome;
  if (!['BOOKED', 'NOT_BOOKED', 'REFUND_FAILED'].includes(outcome)) return { ok: false, error: 'Choose what happened.' };
  const reference = String(formData.get('reference') ?? '').trim().slice(0, 60);
  const reason = String(formData.get('reason') ?? '').trim().slice(0, 300);
  if (outcome === 'BOOKED' && !/^[\w./-]{3,60}$/.test(reference)) return { ok: false, error: 'Enter the supplier booking reference (letters, numbers, - / . only).' };
  if (!reason) return { ok: false, error: 'Add a short note: who you checked with and what they said.' };

  const booking = await db.booking.findUnique({ where: { id: bookingId }, select: { agencyId: true, bookedById: true, supplierJson: true } });
  if (!booking) return { ok: false, error: 'Booking not found.' };
  // A Leamigo reference is checked live before it is recorded as booked.
  if (outcome === 'BOOKED') {
    const target = (JSON.parse(booking.supplierJson ?? '[]') as SupplierItem[])[index];
    if (target?.supplier === 'LEAMIGO') {
      try { await leamigoBookingLive(productOf(target), reference); }
      catch { return { ok: false, error: `Leamigo has no ${productOf(target)} booking ${reference}. Check the reference.` }; }
    }
  }

  let item: SupplierItem | undefined;
  let busy = false;
  const r = await changeSupplierItems(bookingId, booking.agencyId, (items, row) => {
    const e = items[index];
    if (!e) return null;
    // The booking request is still waiting on the supplier (a stale page can post this too).
    if (stillBooking(e, row.bookedAt)) { busy = true; return null; }
    item = e;
    if (outcome === 'BOOKED') {
      if (e.status !== 'PENDING') return null;
      e.status = 'CONFIRMED'; e.reference = reference; e.error = undefined;
      if (e.supplier === 'UNIFYSTAYS') e.unifyStatus = 'CONFIRMED';
      return {};
    }
    if (outcome === 'NOT_BOOKED') {
      if (e.status !== 'PENDING') return null;
      e.status = 'FAILED'; e.error = 'Not booked: checked with the supplier by Global Guides.';
      return { refunds: [{ item: e, amountPaise: refundBase(e), note: `Not booked · ${itemLabel(e)}` }] };
    }
    // Older failed items were never refunded: refund them now.
    if (e.status !== 'FAILED' || e.cancellation) return null;
    return { refunds: [{ item: e, amountPaise: refundBase(e), note: `Not booked · ${itemLabel(e)}` }] };
  }, { userId: actor.userId });
  if (busy) return { ok: false, error: 'This booking is still in progress with the supplier. Check again in a few minutes.' };
  if (!r || !item) return { ok: false, error: 'This item was already updated. Reload the page.' };

  await adminAudit(actor, { action: `booking.settle.${outcome.toLowerCase()}`, agencyId: booking.agencyId, amountPaise: BigInt(r.refundedPaise), reason, meta: { bookingId, index, reference: reference || undefined, item: itemLabel(item) } });
  if (outcome === 'BOOKED') {
    await emitNotification({ agencyId: booking.agencyId, userId: booking.bookedById, kind: 'BOOKING_CONFIRMED', href: '/bookings', title: `${itemLabel(item)} is confirmed · ${r.booking.proposal.code}`, body: `Supplier reference ${reference}.` });
    if (r.status === 'CONFIRMED') await notifyStaff({ agencyId: booking.agencyId, userId: booking.bookedById, template: 'booking_confirmed', data: { code: r.booking.proposal.code, tripName: r.booking.proposal.name, paidPaise: r.booking.paidPaise - r.booking.refundedPaise, test: r.booking.isTest, href: '/bookings' } });
  } else {
    await announceCancellation(r, item, 'was not booked');
  }
  for (const p of ['/admin/bookings', '/admin/leamigo', '/bookings', '/statement', '/proposals']) revalidatePath(p);
  return { ok: true, message: outcome === 'BOOKED' ? 'Marked as booked.' : `Marked as not booked. ${r.refundedPaise > 0 ? `₹${(r.refundedPaise / 100).toLocaleString('en-IN')} refunded to the agency wallet.` : 'Nothing to refund.'}` };
}
