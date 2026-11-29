import { db } from '@/lib/db/client';
import { Card, CardContent } from '@/components/ui/card';
import { Pill } from '@/components/ui/pill';
import { statusLabel } from '@/lib/labels';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState } from '@/components/ui/empty-state';
import { Button, ButtonLink } from '@/components/ui/button';
import { requireAgency } from '@/lib/auth/ctx';
import { formatDateShort, formatINR } from '@/lib/utils';
import { StatCard } from '@/components/ui/stat-card';
import { Briefcase, FileCheck } from 'lucide-react';
import Link from 'next/link';
import { SupplierItems, type SupplierRow } from '@/components/bookings/supplier-items';
import type { SupplierItem } from '@/lib/bookings/confirm';
import { TEST_BOOKING_LABEL } from '@/lib/flags';
import { refreshPendingUnify } from '@/lib/bookings/unifystays';

function supplierRows(json: string | null): SupplierRow[] {
  if (!json) return [];
  try {
    return (JSON.parse(json) as SupplierItem[]).map((x): SupplierRow => x.supplier === 'HOTELBEDS'
      ? { supplier: x.supplier, status: x.status, reference: x.reference, title: x.hotelName, detail: `${x.cityName} · ${x.checkIn} → ${x.checkOut}`, netPaise: x.netPaise, error: x.error }
      : x.supplier === 'UNIFYSTAYS'
      ? { supplier: x.supplier, status: x.status, reference: x.reference, idempotencyKey: x.idempotencyKey, title: x.hotelName, detail: `${x.cityName} · ${x.checkIn} → ${x.checkOut}${x.hotelConfirmationNumber ? ` · Hotel conf. ${x.hotelConfirmationNumber}` : ''}`, netPaise: x.netPaise, error: x.error }
      : { supplier: x.supplier, status: x.status, reference: x.reference, title: x.product === 'activity' ? x.fromName : x.product === 'rental' ? `Car with driver · ${x.fromName}` : `${x.fromName} → ${x.toName}`, detail: `${x.pickupDate}${x.pickupTime ? ` ${x.pickupTime}` : ''} · ${x.vehicleName}${x.product === 'rental' ? ` · ${x.toName}` : ''}`, netPaise: x.netPaise, error: x.error });
  } catch { return []; }
}

export const dynamic = 'force-dynamic';

const statusVariant: Record<string, 'success' | 'warning' | 'danger' | 'neutral'> = {
  CONFIRMED: 'success', PENDING: 'warning', CANCELLED: 'danger',
};

export const metadata = { title: 'Bookings' };

export default async function BookingsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  // Paid amounts are wallet debits, kept in rupees whatever the selling currency.
  const fmt = formatINR;
  const actor = await requireAgency();
  const sp = await searchParams;
  const where: any = { agencyId: actor.agencyId };
  if (sp.status) where.status = sp.status;

  // Settle a few pending hotels first so the list is fresh, without waiting long on a slow supplier.
  await Promise.race([refreshPendingUnify({ agencyId: actor.agencyId }, 3), new Promise((r) => setTimeout(r, 4_000))]);
  const rows = await db.booking.findMany({
    where, orderBy: { bookedAt: 'desc' },
    // Only the proposal columns the table shows — not its itinerary JSON.
    include: { proposal: { select: { id: true, code: true, name: true, travelDate: true, lead: { select: { customerName: true } } } } },
    take: 100,
  });

  const totalSpend = rows.filter((b) => b.status === 'CONFIRMED').reduce((s, b) => s + b.paidPaise, 0n);

  return (
    <div className="shell py-8 lg:py-10 space-y-6">
      <PageHeader
        title="My bookings"
        description="Confirmed and pending bookings. Each row links back to the proposal it was converted from."
        actions={<ButtonLink href="/itinerary/new">New trip</ButtonLink>}
      />

      <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">
        <StatCard label="Total bookings" value={String(rows.length)} />
        <StatCard label="Confirmed" value={String(rows.filter((b) => b.status === 'CONFIRMED').length)} tone="success" />
        {/* Pending = waiting: the warning-chip pair (amber wash, deep amber text), not orange. */}
        <Card>
          <CardContent className="pt-4">
            <p className="label">Pending</p>
            <p className="mt-2 leading-none"><span className="inline-flex items-center rounded-[5px] bg-amber-100 text-amber-900 px-2 py-1 text-[26px] font-extrabold tnum tracking-[-0.02em]">{rows.filter((b) => b.status === 'PENDING').length}</span></p>
          </CardContent>
        </Card>
        <div className="col-span-2 lg:col-span-1 min-w-0"><StatCard label="Confirmed value" value={fmt(totalSpend)} mono /></div>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-[rgb(var(--text-secondary))] mr-1">Filter:</span>
        <FilterPill href="/bookings" label="All" active={!sp.status} />
        {['PENDING', 'CONFIRMED', 'CANCELLED'].map((s) => (
          <FilterPill key={s} href={`/bookings?status=${s}`} label={statusLabel(s)} active={sp.status === s} />
        ))}
      </div>

      <Card>
        <CardContent className="pt-2">
          {rows.length === 0 ? (
            <EmptyState
              icon={<Briefcase className="w-7 h-7" />}
              title="No bookings yet"
              body="Once a customer accepts a proposal and you convert it to a booking, it'll appear here with PNRs and status."
              primary={{ label: 'See proposals', href: '/proposals' }}
              secondary={{ label: 'Build a new trip', href: '/itinerary/new' }}
            />
          ) : (
            <>
            {/* Phones: stacked cards instead of a sideways-scrolling table. */}
            <ul className="md:hidden divide-y divide-border-subtle">
              {rows.map((b) => (
                <li key={b.id} className="py-4 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link href={`/itinerary/${b.proposal.id}/customize` as any} className="inline-flex items-center min-h-6 hit-area font-mono text-[12.5px] font-bold text-crimson-700 hover:underline">{b.proposal.code}</Link>
                      <div className="font-bold text-ink truncate">{b.proposal.lead?.customerName ?? '—'}</div>
                      <div className="text-[13px] text-[rgb(var(--text-secondary))] break-words">{b.proposal.name}</div>
                    </div>
                    <span className="flex gap-1.5 shrink-0">{b.isTest && <Pill variant="warning" title={TEST_BOOKING_LABEL}>Test</Pill>}<Pill variant={statusVariant[b.status] ?? 'neutral'}>{statusLabel(b.status)}</Pill></span>
                  </div>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-[12.5px] tnum">
                    <span className="text-[rgb(var(--text-secondary))]">Travel <span className="font-mono text-ink">{formatDateShort(b.proposal.travelDate)}</span> · Booked <span className="font-mono">{formatDateShort(b.bookedAt)}</span></span>
                    <span className="money font-bold text-[13.5px]">{fmt(b.paidPaise)}</span>
                  </div>
                  {b.pnrs && <div className="font-mono text-xs text-[rgb(var(--text-secondary))] break-all">PNR {b.pnrs}</div>}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1">
                    {b.supplierJson && <SupplierItems bookingId={b.id} code={b.proposal.code} items={supplierRows(b.supplierJson)} />}
                    <a href={`/api/booking-voucher/${b.proposal.id}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 min-h-6 hit-area text-xs font-semibold text-crimson-700 hover:underline" title="Download voucher PDF"><FileCheck className="w-3.5 h-3.5" />Voucher</a>
                  </div>
                </li>
              ))}
            </ul>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-[13.5px] tnum">
                <thead>
                  <tr className="text-left label border-b border-border">
                    <th className="py-3 pr-4 font-bold">Proposal #</th>
                    <th className="py-3 pr-4 font-bold">Customer</th>
                    <th className="py-3 pr-4 font-bold">Trip</th>
                    <th className="py-3 pr-4 font-bold">Travel</th>
                    <th className="py-3 pr-4 font-bold">Booked</th>
                    <th className="py-3 pr-4 font-semibold text-right">Paid</th>
                    <th className="py-3 pr-4 font-bold">Status</th>
                    <th className="py-3 pr-4 font-bold">PNRs</th>
                    <th className="py-3 pl-4 font-semibold text-right">Voucher</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((b) => (
                    <tr key={b.id} className="border-b border-border-subtle hover:bg-surface-2 transition-colors">
                      <td className="py-3 pr-4 font-mono text-[12.5px] font-bold"><Link href={`/itinerary/${b.proposal.id}/customize` as any} className="text-crimson-700 hover:underline">{b.proposal.code}</Link></td>
                      <td className="py-3 pr-4">{b.proposal.lead?.customerName ?? '—'}</td>
                      <td className="py-3 pr-4">{b.proposal.name}</td>
                      <td className="py-3 pr-4 font-mono text-[12.5px] whitespace-nowrap">{formatDateShort(b.proposal.travelDate)}</td>
                      <td className="py-3 pr-4 font-mono text-[12.5px] whitespace-nowrap text-[rgb(var(--text-secondary))]">{formatDateShort(b.bookedAt)}</td>
                      <td className="py-3 pr-4 money text-right">{fmt(b.paidPaise)}</td>
                      <td className="py-3 pr-4"><span className="inline-flex gap-1.5">{b.isTest && <Pill variant="warning" title={TEST_BOOKING_LABEL}>Test</Pill>}<Pill variant={statusVariant[b.status] ?? 'neutral'}>{statusLabel(b.status)}</Pill></span></td>
                      <td className="py-3 pr-4 font-mono text-xs text-[rgb(var(--text-secondary))]">{b.pnrs ?? '—'}</td>
                      <td className="py-3 pl-4 text-right whitespace-nowrap space-x-3">
                        {b.supplierJson && <SupplierItems bookingId={b.id} code={b.proposal.code} items={supplierRows(b.supplierJson)} />}
                        <a href={`/api/booking-voucher/${b.proposal.id}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 min-h-6 hit-area text-xs font-semibold text-crimson-700 hover:underline" title="Download voucher PDF"><FileCheck className="w-3.5 h-3.5" />Voucher</a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function FilterPill({ href, label, active }: { href: string; label: string; active: boolean }) {
  return (
    <Link href={href as any} className={`px-3 h-11 sm:h-9 inline-flex items-center rounded-md text-[12.5px] font-bold border transition-colors cursor-pointer ${active ? 'bg-ink text-white border-ink' : 'bg-surface text-navy-700 border-border hover:border-border-strong'}`}>{label}</Link>
  );
}
