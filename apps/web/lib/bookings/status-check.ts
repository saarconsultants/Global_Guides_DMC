// Ask Unifystays where a pending hotel stands and record it. Server-only.
// Used by POST /api/bookings/hotel-status (agent presses Check status) and the daily cron.
// A stay that ends FAILED or CANCELLED before it was confirmed is refunded in full, once.
// A row saved without a reference (the answer was lost) is found by its Idempotency-Key;
// "no booking for that key" means it was never made.

import { bookingStatus, bookingByIdempotencyKey } from '@gg/unifystays';
import { statusFields, AWAITING_REVIEW } from './unifystays';
import { changeSupplierItems, refundBase, announceCancellation } from './settle';
import { formatInr } from '@/lib/format';
import type { SupplierItem } from './confirm';

export type StatusCheck = { ok: true; status: string; message: string } | { ok: false; error: string; httpStatus: number };

export async function checkUnifyItem(bookingId: string, agencyId: string, match: { reference?: string; key?: string }, userId: string | null, current: SupplierItem[]): Promise<StatusCheck> {
  const find = (items: SupplierItem[]) => items.find((h) => h.supplier === 'UNIFYSTAYS' && (match.reference ? h.reference === match.reference : !!match.key && h.idempotencyKey === match.key));
  const entry = find(current);
  if (!entry || entry.supplier !== 'UNIFYSTAYS') return { ok: false, error: 'No hotel booking with that reference.', httpStatus: 404 };
  if (entry.status !== 'PENDING') return { ok: true, status: entry.status, message: `Already ${entry.status.toLowerCase()}.` };

  const s = entry.reference ? await bookingStatus(entry.reference) : await bookingByIdempotencyKey(entry.idempotencyKey);
  const next = s ? statusFields(s) : { status: 'FAILED' as const };
  const ended = next.status === 'FAILED' || next.status === 'CANCELLED';
  let item: SupplierItem | undefined;
  const r = await changeSupplierItems(bookingId, agencyId, (items) => {
    const e = find(items);
    if (!e || e.supplier !== 'UNIFYSTAYS' || e.status !== 'PENDING') return null;
    item = e;
    Object.assign(e, next);
    e.error = !s ? 'The supplier never created this booking.'
      : next.status === 'FAILED' ? s.message ?? 'The supplier did not confirm the booking.'
      : next.status === 'CANCELLED' ? 'The supplier cancelled this booking before confirming it.'
      : s.status === 'AWAITING_REVIEW' ? AWAITING_REVIEW : undefined;
    return ended ? { refunds: [{ item: e, amountPaise: refundBase(e), note: `Hotel not confirmed · ${e.hotelName}${e.reference ? ` · ref ${e.reference}` : ''}` }] } : {};
  }, { userId });
  if (!r || !item || item.supplier !== 'UNIFYSTAYS') return { ok: true, status: 'UNCHANGED', message: 'This item was already updated. Reload to see it.' };
  if (ended) await announceCancellation(r, item, 'was not confirmed by the supplier');
  return {
    ok: true, status: next.status,
    message: next.status === 'CONFIRMED' ? `${item.hotelName} is confirmed.`
      : ended ? `${item.hotelName} was not confirmed.${r.booking.isTest ? ' Test booking: nothing was charged.' : r.refundedPaise > 0 ? ` ${formatInr(r.refundedPaise)} refunded to your wallet.` : ''}`
      : `${item.hotelName} is still waiting for the supplier.`,
  };
}
