import { db } from '@/lib/db/client';
import { Card, CardContent } from '@/components/ui/card';
import { Pill } from '@/components/ui/pill';
import { statusLabel } from '@/lib/labels';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState } from '@/components/ui/empty-state';
import { ButtonLink } from '@/components/ui/button';
import { FilterChip } from '@/components/ui/filter-bar';
import { requireAgency } from '@/lib/auth/ctx';
import { can, proposalScope } from '@/lib/auth/permissions';
import { TEST_BOOKING_LABEL } from '@/lib/flags';
import { formatDateIST, formatTripDate } from '@/lib/format';
import { formatINR } from '@/lib/utils';
import { refreshPendingUnify } from '@/lib/bookings/status-check';
import { StatCard } from '@/components/ui/stat-card';
import { Briefcase } from 'lucide-react';
import Link from 'next/link';
import { SupplierItems } from '@/components/bookings/supplier-items';
import { supplierRows, refsText } from '@/lib/bookings/rows';
import { VoucherLinks } from '@/components/bookings/voucher-links';
import { invoiceAvailable } from '@/lib/pdf/invoice-data';

export const dynamic = 'force-dynamic';

const statusVariant: Record<string, 'success' | 'warning' | 'danger' | 'neutral'> = {
  CONFIRMED: 'success', PENDING: 'warning', CANCELLED: 'danger',
};
const STATUSES = ['PENDING', 'CONFIRMED', 'CANCELLED'];
const PAGE_SIZE = 50;

export const metadata = { title: 'Bookings' };

export default async function BookingsPage({ searchParams }: { searchParams: Promise<{ status?: string; page?: string }> }) {
  // Paid amounts are wallet debits, kept in rupees whatever the selling currency.
  const fmt = formatINR;
  const actor = await requireAgency();
  const canManage = can(actor.role, 'booking.cancel');
  const showMoney = can(actor.role, 'cost.view');
  const sp = await searchParams;
  const status = STATUSES.includes(String(sp.status)) ? String(sp.status) : undefined;
  // Counsellors see bookings of their own proposals only (same scope as Proposals and the voucher).
  const mine = { agencyId: actor.agencyId, proposal: proposalScope(actor) };
  const where = { ...mine, ...(status ? { status } : {}) };

  // Settle a few pending hotels first so the list is fresh, without waiting long on a slow supplier.
  await Promise.race([refreshPendingUnify({ agencyId: actor.agencyId }, 3), new Promise((r) => setTimeout(r, 4_000))]);
  // Tiles count every booking of the agency, whatever filter or page is showing.
  const [groups, filteredTotal] = await Promise.all([
    db.booking.groupBy({ by: ['status'], where: mine, _count: { _all: true }, _sum: { paidPaise: true, refundedPaise: true } }),
    db.booking.count({ where }),
  ]);
  const pages = Math.max(1, Math.ceil(filteredTotal / PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, parseInt(String(sp.page ?? '1'), 10) || 1));
  const rows = await db.booking.findMany({
    where, orderBy: { bookedAt: 'desc' },
    // Only the proposal columns the table shows — not its itinerary JSON.
    include: { proposal: { select: { id: true, code: true, name: true, travelDate: true, lead: { select: { customerName: true, customerEmail: true } } } } },
    take: PAGE_SIZE, skip: (page - 1) * PAGE_SIZE,
  });

  const tax = await db.agency.findUnique({ where: { id: actor.agencyId }, select: { gstin: true, gstPct: true } });
  const invoiceOn = !!tax && invoiceAvailable(tax);

  const count = (s?: string) => groups.filter((g) => !s || g.status === s).reduce((n, g) => n + g._count._all, 0);
  const confirmed = groups.find((g) => g.status === 'CONFIRMED');
  // What confirmed bookings cost after refunds already made.
  const totalSpend = (confirmed?._sum.paidPaise ?? 0n) - (confirmed?._sum.refundedPaise ?? 0n);
  const href = (p: { status?: string; page?: number }) => {
    const q = new URLSearchParams();
    if (p.status) q.set('status', p.status);
    if (p.page && p.page > 1) q.set('page', String(p.page));
    return `/bookings${q.size ? `?${q}` : ''}`;
  };
  const manage = (b: (typeof rows)[number]) => b.supplierJson && <SupplierItems bookingId={b.id} code={b.proposal.code} items={supplierRows(b.supplierJson, { money: showMoney })} canManage={canManage} isTest={b.isTest} testLabel={TEST_BOOKING_LABEL} showMoney={showMoney} />;
  const paid = (b: (typeof rows)[number]) => <>{fmt(b.paidPaise)}{b.refundedPaise > 0n && <span className="block text-[11.5px] font-normal text-[rgb(var(--text-secondary))]">refunded {fmt(b.refundedPaise)}</span>}</>;

  return (
    <div className="shell py-8 lg:py-10 space-y-6">
      <PageHeader
        title="My bookings"
        description="Confirmed, pending and cancelled bookings. Open a booking code for its travellers, items, cancellation terms and payments."
        actions={<ButtonLink href="/itinerary/new" variant="secondary">New trip</ButtonLink>}
      />

      <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">
        <StatCard label="Total bookings" value={String(count())} />
        <StatCard label="Confirmed" value={String(count('CONFIRMED'))} tone="success" />
        {/* Pending = waiting: the warning-chip pair (amber wash, deep amber text), not orange. */}
        <Card>
          <CardContent className="pt-4">
            <p className="label">Pending</p>
            <p className="mt-2 leading-none"><span className="inline-flex items-center rounded-[5px] bg-amber-100 text-amber-900 px-2 py-1 text-[26px] font-extrabold tnum tracking-[-0.02em]">{count('PENDING')}</span></p>
          </CardContent>
        </Card>
        {showMoney && <div className="col-span-2 lg:col-span-1 min-w-0"><StatCard label="Confirmed value" value={fmt(totalSpend)} mono /></div>}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-[rgb(var(--text-secondary))] mr-1">Filter:</span>
        <FilterChip href="/bookings" active={!status}>All</FilterChip>
        {STATUSES.map((s) => (
          <FilterChip key={s} href={href({ status: s })} active={status === s}>{statusLabel(s)}</FilterChip>
        ))}
      </div>

      <Card>
        <CardContent className="pt-2">
          {rows.length === 0 ? (
            status ? (
              <EmptyState icon={<Briefcase className="w-7 h-7" />} title={`No ${statusLabel(status).toLowerCase()} bookings`} body="Choose another filter to see the rest." primary={{ label: 'Show all bookings', href: '/bookings' }} />
            ) : (
            <EmptyState
              icon={<Briefcase className="w-7 h-7" />}
              title="No bookings yet"
              body="Once a customer accepts a proposal and you convert it to a booking, it'll appear here with supplier references and status."
              primary={{ label: 'See proposals', href: '/proposals' }}
              secondary={{ label: 'Build a new trip', href: '/itinerary/new' }}
            />
            )
          ) : (
            <>
            {/* Phones: stacked cards instead of a sideways-scrolling table. */}
            <ul className="md:hidden divide-y divide-border-subtle">
              {rows.map((b) => (
                <li key={b.id} className="py-4 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link href={`/bookings/${b.id}` as any} className="inline-flex items-center min-h-6 hit-area font-mono text-[12.5px] font-bold text-crimson-700 hover:underline">{b.proposal.code}</Link>
                      <div className="font-bold text-ink truncate">{b.proposal.lead?.customerName ?? '—'}</div>
                      <div className="text-[13px] text-[rgb(var(--text-secondary))] break-words">{b.proposal.name}</div>
                    </div>
                    <Pill variant={statusVariant[b.status] ?? 'neutral'}>{statusLabel(b.status)}</Pill>
                  </div>
                  {b.isTest && <p className="text-xs font-bold text-amber-900">{TEST_BOOKING_LABEL}</p>}
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-[12.5px] tnum">
                    <span className="text-[rgb(var(--text-secondary))]">Travel <span className="font-mono text-ink">{formatTripDate(b.proposal.travelDate)}</span> · Booked <span className="font-mono">{formatDateIST(b.bookedAt)}</span></span>
                    {showMoney && <span className="money font-bold text-[13.5px] text-right">{paid(b)}</span>}
                  </div>
                  {b.pnrs && <div className="font-mono text-xs text-[rgb(var(--text-secondary))] break-all">Ref {refsText(b.pnrs)}</div>}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1">
                    {manage(b)}
                    <VoucherLinks proposalId={b.proposal.id} code={b.proposal.code} status={b.status} isTest={b.isTest} customerEmail={b.proposal.lead?.customerEmail} invoiceOn={invoiceOn} />
                  </div>
                </li>
              ))}
            </ul>
            <div className="hidden md:block overflow-x-auto" tabIndex={0} role="region" aria-label="Bookings">
              <table className="w-full text-[13.5px] tnum">
                <thead>
                  <tr className="text-left label border-b border-border">
                    <th className="py-3 pr-4 font-bold">Proposal #</th>
                    <th className="py-3 pr-4 font-bold">Customer</th>
                    <th className="py-3 pr-4 font-bold">Trip</th>
                    <th className="py-3 pr-4 font-bold">Travel</th>
                    <th className="py-3 pr-4 font-bold">Booked</th>
                    {showMoney && <th className="py-3 pr-4 font-semibold text-right">Paid</th>}
                    <th className="py-3 pr-4 font-bold">Status</th>
                    <th className="py-3 pr-4 font-bold">Supplier refs</th>
                    <th className="py-3 pl-4 font-semibold text-right">Voucher</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((b) => (
                    <tr key={b.id} className="border-b border-border-subtle hover:bg-surface-2 transition-colors">
                      <td className="py-3 pr-4 font-mono text-[12.5px] font-bold"><Link href={`/bookings/${b.id}` as any} className="text-crimson-700 hover:underline">{b.proposal.code}</Link></td>
                      <td className="py-3 pr-4">{b.proposal.lead?.customerName ?? '—'}</td>
                      <td className="py-3 pr-4">{b.proposal.name}</td>
                      <td className="py-3 pr-4 font-mono text-[12.5px] whitespace-nowrap">{formatTripDate(b.proposal.travelDate)}</td>
                      <td className="py-3 pr-4 font-mono text-[12.5px] whitespace-nowrap text-[rgb(var(--text-secondary))]">{formatDateIST(b.bookedAt)}</td>
                      {showMoney && <td className="py-3 pr-4 money text-right">{paid(b)}</td>}
                      <td className="py-3 pr-4"><Pill variant={statusVariant[b.status] ?? 'neutral'}>{statusLabel(b.status)}</Pill>{b.isTest && <span className="block mt-1 text-[11.5px] font-bold text-amber-900">{TEST_BOOKING_LABEL}</span>}</td>
                      <td className="py-3 pr-4 font-mono text-xs text-[rgb(var(--text-secondary))]">{refsText(b.pnrs) ?? '—'}</td>
                      <td className="py-3 pl-4 text-right whitespace-nowrap space-x-3">
                        {manage(b)}
                        <VoucherLinks proposalId={b.proposal.id} code={b.proposal.code} status={b.status} isTest={b.isTest} customerEmail={b.proposal.lead?.customerEmail} invoiceOn={invoiceOn} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <nav aria-label="Pages" className="flex flex-wrap items-center justify-between gap-3 pt-4 text-[13px] text-[rgb(var(--text-secondary))]">
              <span className="tnum">Showing {(page - 1) * PAGE_SIZE + 1}–{(page - 1) * PAGE_SIZE + rows.length} of {filteredTotal}</span>
              {pages > 1 && (
                <span className="flex gap-2">
                  {page > 1 && <FilterChip href={href({ status, page: page - 1 })}>Previous</FilterChip>}
                  {page < pages && <FilterChip href={href({ status, page: page + 1 })}>Next</FilterChip>}
                </span>
              )}
            </nav>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
