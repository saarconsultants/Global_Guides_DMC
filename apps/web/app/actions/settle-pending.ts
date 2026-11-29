'use server';
// Platform admin: settle a Leamigo item left PENDING because the supplier didn't answer the booking
// call. Either it was booked (enter Leamigo's reference, checked live) or it wasn't (refund it once).

import { revalidatePath } from 'next/cache';
import { requireSuperAdmin } from '@/lib/auth/ctx';
import { db } from '@/lib/db/client';
import { claimOnce } from '@/lib/db/idempotency';
import { adminAudit } from '@/lib/db/audit';
import { emitNotification } from '@/lib/db/notifications';
import { formatInr } from '@/lib/format';
import { leamigoBookingLive } from '@gg/leamigo';
import { productOf } from '@/lib/bookings/leamigo';
import { settledStatus, pnrsOf } from '@/lib/bookings/status';
import type { SupplierItem } from '@/lib/bookings/confirm';

export interface SettleState { ok: boolean; error?: string; done?: string }

export async function settleLeamigoPendingAction(_prev: SettleState, formData: FormData): Promise<SettleState> {
  const actor = await requireSuperAdmin();
  const bookingId = String(formData.get('bookingId') ?? '');
  const key = String(formData.get('key') ?? '');
  const booked = formData.get('decision') === 'booked';
  const reference = String(formData.get('reference') ?? '').trim();
  const booking = await db.booking.findUnique({ where: { id: bookingId }, include: { proposal: { select: { code: true } } } });
  if (!booking?.supplierJson) return { ok: false, error: 'Booking not found.' };
  const items = JSON.parse(booking.supplierJson) as SupplierItem[];
  const entry = items.find((h) => h.supplier === 'LEAMIGO' && h.key === key && h.status === 'PENDING');
  if (!entry || entry.supplier !== 'LEAMIGO') return { ok: false, error: 'This item is no longer waiting. Reload the page.' };

  if (booked) {
    if (!reference) return { ok: false, error: 'Enter the Leamigo booking reference.' };
    try { await leamigoBookingLive(productOf(entry), reference); }
    catch { return { ok: false, error: `Leamigo has no ${productOf(entry)} booking ${reference}. Check the reference.` }; }
    Object.assign(entry, { status: 'CONFIRMED', reference, error: undefined });
  } else {
    Object.assign(entry, { status: 'FAILED', error: 'Not booked at the supplier. Refunded to the wallet.' });
  }
  const refund = !booked && !booking.isTest && entry.netPaise > 0 ? BigInt(entry.netPaise) : 0n;
  const status = settledStatus(items);

  const changed = await db.$transaction(async (tx) => {
    const claimed = await tx.booking.updateMany({
      where: { id: booking.id, supplierJson: booking.supplierJson },
      data: { supplierJson: JSON.stringify(items), ...(status ? { status } : {}), pnrs: pnrsOf(items) },
    });
    if (claimed.count === 0) return false;
    // Nothing left booked or waiting: the trip can be booked again (DECISIONS: back to Accepted).
    if (status === 'CANCELLED') await tx.proposal.updateMany({ where: { id: booking.proposalId, status: 'BOOKED' }, data: { status: 'ACCEPTED' } });
    if (refund > 0n && (await claimOnce(tx, `refund:${booking.id}:LEAMIGO:${key}`))) {
      await tx.agency.update({ where: { id: booking.agencyId }, data: { walletPaise: { increment: refund } } });
      await tx.walletTxn.create({ data: { agencyId: booking.agencyId, type: 'REFUND', amountPaise: refund, ref: booking.proposal.code, bookingId: booking.id, createdById: actor.userId, note: `Not booked · ${entry.fromName}${entry.product === 'activity' ? '' : ` → ${entry.toName}`}` } });
    }
    await adminAudit(actor, { action: booked ? 'booking.pending_confirmed' : 'booking.pending_refunded', agencyId: booking.agencyId, amountPaise: refund || null, meta: { bookingId: booking.id, key, reference: reference || undefined } }, tx);
    return true;
  });
  if (!changed) return { ok: false, error: 'This booking changed meanwhile. Reload and try again.' };

  await emitNotification({
    agencyId: booking.agencyId, userId: booking.bookedById ?? null, kind: booked ? 'BOOKING_CONFIRMED' : 'BOOKING_FAILED',
    title: `${booked ? 'Confirmed' : 'Not booked'} · ${booking.proposal.code}`,
    body: booked ? `${entry.fromName} is confirmed (reference ${reference}).` : `${entry.fromName} was not booked.${refund > 0n ? ` ${formatInr(entry.netPaise)} refunded to your wallet.` : ''}`,
    href: '/bookings',
  });
  revalidatePath('/admin/leamigo');
  revalidatePath('/bookings');
  return { ok: true, done: booked ? `Marked booked (LM ${reference}).` : refund > 0n ? 'Marked not booked and refunded.' : 'Marked not booked.' };
}
