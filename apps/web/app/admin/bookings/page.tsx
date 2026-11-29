// Admin › Bookings: bookings that need a person, across every agency. A supplier that never answered
// leaves an item "Waiting" (it may be booked): check with the supplier, then mark it booked or not
// booked (refund). Older failed items that were never refunded can be refunded here.
import Link from 'next/link';
import { AdminPage, FilterChip, GhostEmpty } from '@/components/admin/admin-ui';
import { SettleItemForm } from '@/components/admin/settle-item-form';
import { db } from '@/lib/db/client';
import { requireSuperAdmin } from '@/lib/auth/ctx';
import { formatDateTimeIST, formatInr } from '@/lib/format';
import { TEST_BOOKING_LABEL } from '@/lib/flags';
import { itemLabel } from '@/lib/bookings/settle';
import { settleItemAction } from '@/app/actions/admin-bookings';
import type { SupplierItem } from '@/lib/bookings/confirm';

export const dynamic = 'force-dynamic';

const SUPPLIER = { HOTELBEDS: 'Hotelbeds', UNIFYSTAYS: 'Unifystays', LEAMIGO: 'Leamigo' } as const;
const parse = (json: string | null): SupplierItem[] => { try { return json ? JSON.parse(json) : []; } catch { return []; } };
const needsPerson = (h: SupplierItem) => h.status === 'PENDING' || (h.status === 'FAILED' && !h.cancellation);

export default async function AdminBookingsPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  await requireSuperAdmin();
  const { view = 'attention' } = await searchParams;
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
                  {b.isTest && <p className="text-xs font-bold text-amber-800">{TEST_BOOKING_LABEL}</p>}
                </div>
                <p className="text-sm tnum text-right">Paid <span className="money font-bold">{formatInr(b.paidPaise)}</span>{b.refundedPaise > 0n && <span className="block text-xs text-[rgb(var(--text-secondary))]">refunded {formatInr(b.refundedPaise)}</span>}</p>
              </div>
              {items.length === 0 && b.status === 'PENDING' && <p className="text-sm text-amber-800">No item details were saved. Check this booking with the suppliers by its code.</p>}
              <ul className="divide-y divide-border-subtle border-t border-border-subtle">
                {items.map((h, i) => (
                  <li key={i} className="py-2 text-sm">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="text-ink">{itemLabel(h)} <span className="text-xs text-[rgb(var(--text-secondary))]">· {SUPPLIER[h.supplier]}{h.reference ? ` · ref ${h.reference}` : ''}{h.supplier === 'UNIFYSTAYS' ? ` · key ${h.idempotencyKey}` : ''}{h.supplier === 'LEAMIGO' ? ` · agent ref ${b.proposal.code}-${h.key}` : h.supplier === 'HOTELBEDS' ? ` · client ref ${b.proposal.code}` : ''}</span></span>
                      <span className="text-xs font-semibold">{h.status.toLowerCase()} · {formatInr(h.chargedPaise ?? h.netPaise)}{h.cancellation ? ` · refunded ${formatInr(h.cancellation.refundPaise)}` : ''}</span>
                    </div>
                    {h.error && <p className="text-xs text-[rgb(var(--text-secondary))]">{h.error}</p>}
                    {needsPerson(h) && <SettleItemForm action={settleItemAction.bind(null, b.id, i)} pending={h.status === 'PENDING'} />}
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
