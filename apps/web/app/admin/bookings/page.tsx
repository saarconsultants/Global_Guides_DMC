// Admin › Bookings: bookings that need a person, across every agency. A supplier that never answered
// leaves an item "Waiting" (it may be booked): check with the supplier, then mark it booked or not
// booked (refund). Older failed items that were never refunded can be refunded here.
// "Online payments" lists recent Razorpay wallet top-ups and customer payments, so support can find
// the payment reference an agent or customer quotes.
import Link from 'next/link';
import { AdminPage, FilterChip, GhostEmpty } from '@/components/admin/admin-ui';
import { SettleItemForm } from '@/components/admin/settle-item-form';
import { db } from '@/lib/db/client';
import { requireSuperAdmin } from '@/lib/auth/ctx';
import { formatDateTimeIST, formatInr } from '@/lib/format';
import { TEST_BOOKING_LABEL } from '@/lib/flags';
import { itemLabel, stillBooking } from '@/lib/bookings/settle';
import { settleItemAction } from '@/app/actions/admin-bookings';
import type { SupplierItem } from '@/lib/bookings/confirm';

export const dynamic = 'force-dynamic';

const SUPPLIER = { HOTELBEDS: 'Hotelbeds', UNIFYSTAYS: 'Unifystays', LEAMIGO: 'Leamigo', CONTRACT: 'Contract · on request' } as const;
const parse = (json: string | null): SupplierItem[] => { try { return json ? JSON.parse(json) : []; } catch { return []; } };
const needsPerson = (h: SupplierItem) => h.status === 'PENDING' || (h.status === 'FAILED' && !h.cancellation);

export default async function AdminBookingsPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  await requireSuperAdmin();
  const { view = 'attention' } = await searchParams;
  if (view === 'payments') return <PaymentsView />;
  const all = view === 'all';
  const rows = await db.booking.findMany({
    where: all ? {} : { OR: [{ status: 'PENDING' }, { supplierJson: { contains: '"status":"FAILED"' } }] },
    include: { agency: { select: { id: true, name: true, code: true } }, proposal: { select: { code: true, name: true } } },
    orderBy: { bookedAt: all ? 'desc' : 'asc' },
    take: 200,
  });
  const shown = rows.map((b) => ({ b, items: parse(b.supplierJson) })).filter(({ b, items }) => all || b.status === 'PENDING' || items.some(needsPerson));

  return (
    <AdminPage>
      <div>
        <h1 className="text-[24px] font-extrabold tracking-[-0.01em] text-ink">Bookings</h1>
        <p className="mt-1 text-sm text-[rgb(var(--text-secondary))]">Items waiting for a supplier answer, and failed items never refunded. Check with the supplier before you settle an item.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <FilterChip href="/admin/bookings" label="Needs attention" active={!all} count={all ? undefined : shown.length} />
        <FilterChip href="/admin/bookings?view=all" label="All recent" active={all} />
        <FilterChip href="/admin/bookings?view=payments" label="Online payments" active={false} />
      </div>
      {shown.length === 0 ? (
        <GhostEmpty title="Nothing needs attention" body="Every booking item is confirmed, cancelled or refunded." />
      ) : (
        <ul className="space-y-4">
          {shown.map(({ b, items }) => (
            <li key={b.id} className="rounded-lg border border-border-subtle bg-surface p-4 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-mono text-[13px] font-bold text-ink">{b.proposal.code} <span className="font-sans font-normal text-[rgb(var(--text-secondary))]">· {b.proposal.name}</span></p>
                  <p className="text-xs text-[rgb(var(--text-secondary))]">
                    <Link href={`/admin/agencies/${b.agency.id}` as any} className="font-semibold text-crimson-700 hover:underline">{b.agency.name}</Link> · {b.agency.code} · booked {formatDateTimeIST(b.bookedAt)} · status {b.status.toLowerCase()}
                  </p>
                  {b.isTest && <p className="text-xs font-bold text-amber-900">{TEST_BOOKING_LABEL}</p>}
                </div>
                <p className="text-sm tnum text-right">Paid <span className="money font-bold">{formatInr(b.paidPaise)}</span>{b.refundedPaise > 0n && <span className="block text-xs text-[rgb(var(--text-secondary))]">refunded {formatInr(b.refundedPaise)}</span>}</p>
              </div>
              {items.length === 0 && b.status === 'PENDING' && <p className="text-sm text-amber-900">No item details were saved. Check this booking with the suppliers by its code.</p>}
              <ul className="divide-y divide-border-subtle border-t border-border-subtle">
                {items.map((h, i) => (
                  <li key={i} className="py-2 text-sm">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="text-ink">{itemLabel(h)} <span className="text-xs text-[rgb(var(--text-secondary))]">· {SUPPLIER[h.supplier]}{h.reference ? ` · ref ${h.reference}` : ''}{h.supplier === 'UNIFYSTAYS' ? ` · key ${h.idempotencyKey}` : ''}{h.supplier === 'LEAMIGO' ? ` · agent ref ${b.proposal.code}-${h.key}` : h.supplier === 'HOTELBEDS' ? ` · client ref ${b.proposal.code}` : ''}</span></span>
                      <span className="text-xs font-semibold">{h.status.toLowerCase()} · {formatInr(h.chargedPaise ?? h.netPaise)}{h.cancellation ? ` · refunded ${formatInr(h.cancellation.refundPaise)}` : ''}</span>
                    </div>
                    {h.error && <p className="text-xs text-[rgb(var(--text-secondary))]">{h.error}</p>}
                    {h.supplier === 'CONTRACT' && (
                      <p className="text-xs text-ink">{h.roomName} · {h.board} · {h.checkIn} → {h.checkOut} · net USD {h.netUsd.toFixed(2)} · <Link href={`/admin/contracts/${h.contractId}` as any} className="font-semibold text-crimson-700 hover:underline">contract</Link>{h.guests.length ? ` · guests: ${h.guests.join(', ')}` : ''}</p>
                    )}
                    {needsPerson(h) && (stillBooking(h, b.bookedAt)
                      ? <p className="text-xs font-semibold text-amber-900">Booking in progress: the supplier has not answered yet. Check again in a few minutes.</p>
                      : <SettleItemForm action={settleItemAction.bind(null, b.id, i)} pending={h.status === 'PENDING'} />)}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </AdminPage>
  );
}

const payVariant = (s: string) => (s === 'PAID' ? 'text-success-600' : s === 'REFUNDED' || s === 'DISPUTED' ? 'text-danger-500' : 'text-[rgb(var(--text-secondary))]');

/** Recent Razorpay top-ups and customer payments, newest first. */
async function PaymentsView() {
  const [topups, custpays] = await Promise.all([
    db.walletTopup.findMany({ orderBy: { createdAt: 'desc' }, take: 50, include: { agency: { select: { id: true, name: true, code: true } } } }),
    db.customerPayment.findMany({ orderBy: { createdAt: 'desc' }, take: 50, include: { agency: { select: { id: true, name: true, code: true } }, proposal: { select: { code: true } } } }),
  ]);
  const rows = [
    ...topups.map((t) => ({ ...t, what: 'Wallet top-up' })),
    ...custpays.map((c) => ({ ...c, what: `Customer payment · ${c.proposal.code}` })),
  ].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, 80);
  return (
    <AdminPage>
      <div>
        <h1 className="text-[24px] font-extrabold tracking-[-0.01em] text-ink">Bookings</h1>
        <p className="mt-1 text-sm text-[rgb(var(--text-secondary))]">Online payments through Razorpay. Created = checkout opened but not paid. Refunds and disputes are never taken from a wallet automatically.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <FilterChip href="/admin/bookings" label="Needs attention" active={false} />
        <FilterChip href="/admin/bookings?view=all" label="All recent" active={false} />
        <FilterChip href="/admin/bookings?view=payments" label="Online payments" active count={rows.length} />
      </div>
      {rows.length === 0 ? (
        <GhostEmpty title="No online payments yet" body="Wallet top-ups and customer payments made online appear here." />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border-subtle bg-surface" tabIndex={0} role="region" aria-label="Online payments">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left label border-b border-border">
                <th className="py-2 px-3 font-semibold">Created</th>
                <th className="py-2 px-3 font-semibold">Agency</th>
                <th className="py-2 px-3 font-semibold">What</th>
                <th className="py-2 px-3 font-semibold">Order / payment</th>
                <th className="py-2 px-3 font-semibold text-right">Amount</th>
                <th className="py-2 px-3 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.orderId} className="border-b border-border-subtle">
                  <td className="py-2 px-3 font-mono text-[12.5px] whitespace-nowrap">{formatDateTimeIST(r.createdAt)}</td>
                  <td className="py-2 px-3"><Link href={`/admin/agencies/${r.agency.id}` as any} className="font-semibold text-crimson-700 hover:underline">{r.agency.name}</Link> <span className="text-xs text-[rgb(var(--text-secondary))]">{r.agency.code}</span></td>
                  <td className="py-2 px-3">{r.what}</td>
                  <td className="py-2 px-3 font-mono text-xs break-all">{r.orderId}{r.paymentId ? <span className="block">{r.paymentId}</span> : null}</td>
                  <td className="py-2 px-3 money text-right whitespace-nowrap">{formatInr(r.amountPaise)}</td>
                  <td className={`py-2 px-3 text-xs font-semibold ${payVariant(r.status)}`}>{r.status.toLowerCase()}{r.paidAt ? <span className="block font-normal text-[rgb(var(--text-secondary))]">paid {formatDateTimeIST(r.paidAt)}</span> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AdminPage>
  );
}
