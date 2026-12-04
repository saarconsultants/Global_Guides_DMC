// The one way to change a booking's supplier items (Booking.supplierJson) and refund the wallet.
// Server-only. Used by confirm, the cancel routes, the status check and the admin settle action.
//
// Safe under concurrency: every write is a compare-and-swap on the JSON text that was read, so two
// requests on the same booking (two tabs, a status check racing a cancel) never both refund, and one
// never undoes the other's change. The loser re-reads and re-applies its change to the fresh items;
// `change` returns null when the item is no longer in the state it expects, and then nothing is written.
//
// Money rules (DECISIONS.md "Money and booking"):
// - Each refund is claimed once (claimOnce `refund:<bookingId>:<supplier>:<reference>`).
// - Booking.refundedPaise never goes above Booking.paidPaise (a test booking has paidPaise 0: no refunds).
// - When nothing is left confirmed or pending, the rest of what was paid comes back too (everything
//   except fees the suppliers kept), the booking is CANCELLED and the proposal goes back to Accepted.

import type { Prisma } from '@prisma/client';
import { db } from '@/lib/db/client';
import { claimOnce } from '@/lib/db/idempotency';
import { emitNotification, tellCounsellorOwner } from '@/lib/db/notifications';
import { notifyStaff } from '@/lib/email/notify';
import { formatInr } from '@/lib/format';
import type { SupplierItem } from './confirm';
import { INTERRUPTED } from './hotelbeds';

export type BookingStatus = 'PENDING' | 'CONFIRMED' | 'CANCELLED';

/** Booking status from its items: anything pending → PENDING; else anything confirmed → CONFIRMED; else CANCELLED. */
export function bookingStatusOf(items: Array<Pick<SupplierItem, 'status'>>): BookingStatus {
  if (items.some((i) => i.status === 'PENDING')) return 'PENDING';
  if (items.some((i) => i.status === 'CONFIRMED')) return 'CONFIRMED';
  return 'CANCELLED';
}

/** "123, 456": supplier references of the confirmed items (no supplier names: agents never see them), or null. */
export function pnrsOf(items: SupplierItem[]): string | null {
  return items.filter((h) => h.status === 'CONFIRMED' && h.reference).map((h) => h.reference).join(', ') || null;
}

/**
 * An item the booking request is still waiting on: its placeholder row, saved before the supplier call,
 * within the request's time limit (confirm route maxDuration 300 s, plus margin). Staff must not settle
 * it yet: the supplier has rightly not got a booking to report.
 */
export function stillBooking(h: SupplierItem, bookedAt: Date, now = Date.now()): boolean {
  return h.status === 'PENDING' && h.error === INTERRUPTED && now - bookedAt.getTime() < 6 * 60_000;
}

/** Item name in words, as agents see it. */
export function itemLabel(h: SupplierItem): string {
  if (h.supplier === 'HOTELBEDS' || h.supplier === 'UNIFYSTAYS' || h.supplier === 'CONTRACT') return h.hotelName;
  return h.product === 'activity' ? h.fromName : h.product === 'rental' ? `Car with driver · ${h.fromName}` : `${h.fromName} → ${h.toName}`;
}

/** What a cancellation refund starts from: what the wallet was charged for the item (older rows: its supplier net). */
export function refundBase(h: Pick<SupplierItem, 'netPaise' | 'chargedPaise'>): number {
  return Math.max(0, h.chargedPaise ?? h.netPaise);
}

/**
 * The confirm click carries the fee the agent saw in the preview. If the fee is now higher (a deadline
 * passed, a new rate), stop and show the new figure instead of cancelling. Null = go ahead.
 */
export function feeChanged(expectedFeePaise: unknown, feePaise: number, refundPaise: number): { ok: false; feeChanged: true; feePaise: number; refundPaise: number; error: string } | null {
  if (typeof expectedFeePaise !== 'number' || !Number.isFinite(expectedFeePaise) || feePaise <= expectedFeePaise) return null;
  return { ok: false, feeChanged: true, feePaise, refundPaise, error: 'The cancellation fee has changed. Check the new fee and confirm again.' };
}

/** Fees the suppliers kept on cancelled items (paise). */
export function feesKept(items: SupplierItem[]): number {
  return items.reduce((s, h) => s + (h.status === 'CANCELLED' ? Math.max(0, h.cancellation?.feePaise ?? 0) : 0), 0);
}

/** How much may still be refunded so refundedPaise never passes paidPaise. */
export function refundRoom(paidPaise: bigint, refundedPaise: bigint): bigint {
  const room = paidPaise - refundedPaise;
  return room > 0n ? room : 0n;
}

/** What comes back when the whole booking is over: paid, minus refunds already made, minus fees kept; never negative. */
export function remainderPaise(paidPaise: bigint, refundsSoFarPaise: bigint, feesKeptPaise: number): bigint {
  const r = paidPaise - refundsSoFarPaise - BigInt(Math.max(0, feesKeptPaise));
  return r > 0n ? r : 0n;
}

export interface ItemRefund {
  /** The item being refunded (an element of the `items` array passed to `change`). */
  item: SupplierItem;
  amountPaise: number;
  note: string;
}

export interface BookingRow {
  id: string; agencyId: string; proposalId: string; status: string; paidPaise: bigint; refundedPaise: bigint;
  isTest: boolean; bookedAt: Date; supplierJson: string | null;
  proposal: { code: string; name: string; status: string; leadId: string | null; ownerUserId: string | null };
}

export interface ChangeResult {
  items: SupplierItem[];
  booking: BookingRow;
  status: BookingStatus;
  previousStatus: string;
  /** Refunded to the wallet by this change, items and remainder together (paise). */
  refundedPaise: number;
  /** True when this change cancelled the whole booking and sent the proposal back to Accepted. */
  released: boolean;
}

class Stale extends Error {}

/**
 * Re-read the booking, let `change` edit the fresh items in place and say what to refund, then write
 * it all in one transaction. Returns null when the booking is gone or `change` returned null.
 * Throws 'Could not record this. Try again.' after repeated collisions.
 */
export async function changeSupplierItems(
  bookingId: string,
  agencyId: string,
  change: (items: SupplierItem[], booking: BookingRow) => { refunds?: ItemRefund[] } | null,
  opts: { userId?: string | null } = {},
): Promise<ChangeResult | null> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const booking = await db.booking.findFirst({
      where: { id: bookingId, agencyId },
      select: { id: true, agencyId: true, proposalId: true, status: true, paidPaise: true, refundedPaise: true, isTest: true, bookedAt: true, supplierJson: true, proposal: { select: { code: true, name: true, status: true, leadId: true, ownerUserId: true } } },
    });
    if (!booking) return null;
    let items: SupplierItem[];
    try { items = booking.supplierJson ? JSON.parse(booking.supplierJson) : []; } catch { return null; }
    const r = change(items, booking);
    if (!r) return null;

    const status = bookingStatusOf(items);
    const released = status === 'CANCELLED' && booking.status !== 'CANCELLED';
    try {
      const refunded = await db.$transaction(async (tx) => {
        let room = refundRoom(booking.paidPaise, booking.refundedPaise);
        let total = 0n;
        const pay = async (key: string, amount: bigint, note: string): Promise<bigint> => {
          const a = amount < room ? amount : room;
          if (a <= 0n || !(await claimOnce(tx, key))) return 0n;
          await tx.agency.update({ where: { id: agencyId }, data: { walletPaise: { increment: a } } });
          await tx.walletTxn.create({ data: { agencyId, type: 'REFUND', amountPaise: a, ref: booking.proposal.code, note, createdById: opts.userId ?? null, bookingId } });
          room -= a; total += a;
          return a;
        };

        for (const f of r.refunds ?? []) {
          const idx = items.indexOf(f.item);
          const key = `refund:${bookingId}:${f.item.supplier}:${f.item.reference ?? `item${idx}`}`;
          const paid = await pay(key, BigInt(Math.max(0, Math.round(f.amountPaise))), f.note);
          f.item.cancellation = { ...(f.item.cancellation ?? { at: new Date().toISOString(), feePaise: 0 }), refundPaise: Number(paid) };
        }

        // Whole booking over: return the rest (e.g. a stored price above the supplier total), keep only supplier fees.
        if (status === 'CANCELLED') {
          const sum = await tx.walletTxn.aggregate({
            where: { agencyId, type: 'REFUND', OR: [{ bookingId }, { bookingId: null, ref: booking.proposal.code, createdAt: { gte: booking.bookedAt } }] },
            _sum: { amountPaise: true },
          });
          const rest = remainderPaise(booking.paidPaise, sum._sum.amountPaise ?? 0n, feesKept(items));
          if (rest > 0n) await pay(`refund:${bookingId}:REMAINDER:final`, rest, `Rest of booking returned · ${booking.proposal.name}`);
        }

        const won = await tx.booking.updateMany({
          where: { id: bookingId, supplierJson: booking.supplierJson },
          data: { supplierJson: JSON.stringify(items), status, pnrs: pnrsOf(items), refundedPaise: { increment: total } },
        });
        if (won.count === 0) throw new Stale();
        if (released) await releaseTrip(tx, booking, items, opts.userId ?? null);
        return total;
      });
      return { items, booking, status, previousStatus: booking.status, refundedPaise: Number(refunded), released };
    } catch (e) {
      if (e instanceof Stale) continue;
      throw e;
    }
  }
  throw new Error('Could not record this. Try again.');
}

/** How far this booking moved the proposal's cost at confirm (+ rise, − fall): what releaseTrip undoes. */
export function costChangeOf(items: SupplierItem[]): number {
  return items.reduce((s, h) => s + (h.chargedPaise != null && h.quotedPaise != null ? h.chargedPaise - h.quotedPaise : 0), 0);
}

/**
 * A fully cancelled booking: the proposal goes back to Accepted (can be booked again) with its cost as
 * quoted (a re-booking applies the new supplier prices again, never on top of these), and the lead to Accepted.
 */
async function releaseTrip(tx: Prisma.TransactionClient, booking: BookingRow, items: SupplierItem[], userId: string | null) {
  const change = BigInt(costChangeOf(items));
  await tx.proposal.updateMany({ where: { id: booking.proposalId, status: 'BOOKED' }, data: { status: 'ACCEPTED', ...(change !== 0n ? { netCostPaise: { decrement: change }, markupPaise: { increment: change } } : {}) } });
  if (booking.proposal.leadId) {
    await tx.lead.updateMany({ where: { id: booking.proposal.leadId, status: 'BOOKED' }, data: { status: 'ACCEPTED' } });
    await tx.leadNote.create({ data: { leadId: booking.proposal.leadId, authorId: userId, kind: 'SYSTEM', body: `Booking ${booking.proposal.code} cancelled. The proposal is back to Accepted and can be booked again.` } });
  }
}

/** Bell + email to the agency owners after an item (or the whole booking) was cancelled. Never throws. */
export async function announceCancellation(r: ChangeResult, item: SupplierItem, reason = 'was cancelled') {
  const { agencyId, proposal } = r.booking;
  const what = r.released ? `Booking ${proposal.code}` : `${itemLabel(item)} in ${proposal.code}`;
  const money = r.booking.isTest ? 'Test booking: nothing was charged.' : r.refundedPaise > 0 ? `${formatInr(r.refundedPaise)} refunded to your wallet.` : 'No refund was due.';
  await emitNotification({ agencyId, userId: null, kind: 'BOOKING_CANCELLED', href: '/bookings', title: `${what} ${reason}`, body: `${proposal.name}. ${money}${r.released ? ' The proposal is back to Accepted.' : ''}` });
  await notifyStaff({ agencyId, template: 'booking_cancelled', data: { code: proposal.code, tripName: proposal.name, item: r.released ? undefined : itemLabel(item), refundedPaise: r.refundedPaise, href: '/bookings' } });
  await tellCounsellorOwner({ agencyId, ownerUserId: proposal.ownerUserId, kind: 'BOOKING_CANCELLED', title: `${what} ${reason}`, body: `${proposal.name}.${r.released ? ' The proposal is back to Accepted.' : ''}` });
}
