// Ask Unifystays where a pending hotel stands and record it. Server-only.
// Used by POST /api/bookings/hotel-status (agent presses Check status) and the daily cron.
// A stay that ends FAILED or CANCELLED before it was confirmed is refunded in full, once.
// A row saved without a reference (the answer was lost) is found by its Idempotency-Key;
// "no booking for that key" means it was never made, once LOOKUP_GRACE_MS has passed since booking.

import { bookingStatus, bookingByIdempotencyKey, isLive } from '@gg/unifystays';
import { statusFields, AWAITING_REVIEW } from './unifystays';
import { changeSupplierItems, refundBase, announceCancellation } from './settle';
import { db } from '@/lib/db/client';
import { emitNotification } from '@/lib/db/notifications';
import { errSummary } from '@/lib/observability';
import { formatInr } from '@/lib/format';
import type { SupplierItem } from './confirm';

const LOOKUP_GRACE_MS = 15 * 60_000;   // a booking still unknown by key after this never reached the supplier

export type StatusCheck = { ok: true; status: string; message: string } | { ok: false; error: string; httpStatus: number };

export async function checkUnifyItem(bookingId: string, agencyId: string, match: { reference?: string; key?: string }, userId: string | null, current: SupplierItem[]): Promise<StatusCheck> {
  const find = (items: SupplierItem[]) => items.find((h) => h.supplier === 'UNIFYSTAYS' && (match.reference ? h.reference === match.reference : !!match.key && h.idempotencyKey === match.key));
  const entry = find(current);
  if (!entry || entry.supplier !== 'UNIFYSTAYS') return { ok: false, error: 'No hotel booking with that reference.', httpStatus: 404 };
  if (entry.status !== 'PENDING') return { ok: true, status: entry.status, message: `Already ${entry.status.toLowerCase()}.` };

  const s = entry.reference ? await bookingStatus(entry.reference) : await bookingByIdempotencyKey(entry.idempotencyKey);
  if (!s) {
    // Unknown so soon after booking may only mean the supplier has not caught up: never refund on that.
    const b = await db.booking.findUnique({ where: { id: bookingId }, select: { bookedAt: true } });
    if (b && Date.now() - b.bookedAt.getTime() < LOOKUP_GRACE_MS) return { ok: true, status: 'PENDING', message: `${entry.hotelName} is still waiting for the supplier.` };
  }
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
  else if (next.status === 'CONFIRMED') await emitNotification({ agencyId, userId: null, kind: 'BOOKING_CONFIRMED', href: '/bookings', title: `Hotel confirmed · ${r.booking.proposal.code}`, body: `${item.hotelName} is confirmed${item.reference ? ` · US ${item.reference}` : ''}.` });
  return {
    ok: true, status: next.status,
    message: next.status === 'CONFIRMED' ? `${item.hotelName} is confirmed.`
      : ended ? `${item.hotelName} was not confirmed.${r.booking.isTest ? ' Test booking: nothing was charged.' : r.refundedPaise > 0 ? ` ${formatInr(r.refundedPaise)} refunded to your wallet.` : ''}`
      : `${item.hotelName} is still waiting for the supplier.`,
  };
}

/** Check pending Unifystays hotels, oldest booking first (at most `cap` bookings): the Bookings page
 *  load and the daily cron. Bookings in parallel, one booking's hotels one after another. Never throws. */
export async function refreshPendingUnify(where: { agencyId?: string }, cap: number, stopAt = Infinity): Promise<{ checked: number; failed: number }> {
  let checked = 0, failed = 0;
  if (!isLive()) return { checked, failed };
  const rows = await db.booking.findMany({
    where: { ...where, status: 'PENDING', supplierJson: { contains: '"supplier":"UNIFYSTAYS"' } },
    select: { id: true, agencyId: true, supplierJson: true }, orderBy: { bookedAt: 'asc' }, take: cap,
  }).catch(() => []);
  await Promise.allSettled(rows.map(async (b) => {
    let items: SupplierItem[];
    try { items = JSON.parse(b.supplierJson ?? '[]'); } catch { return; }
    for (const h of items) {
      if (Date.now() > stopAt) return;   // stay inside the caller's time limit; the rest wait for the next run
      if (h.supplier !== 'UNIFYSTAYS' || h.status !== 'PENDING') continue;
      try {
        // changeSupplierItems re-reads the row for each write, so a stale `items` here is safe.
        await checkUnifyItem(b.id, b.agencyId, h.reference ? { reference: h.reference } : { key: h.idempotencyKey }, null, items);
        checked++;
      } catch (e) {
        failed++;
        console.error('[unify-refresh]', b.id, errSummary(e));
      }
    }
  }));
  return { checked, failed };
}
