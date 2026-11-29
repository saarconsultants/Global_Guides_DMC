// One booking: travellers and contact, every item with its reference, status and the cancellation
// terms accepted at booking, what was charged and refunded, and the wallet lines. Agency-scoped.
// Cancel and changes use the same controls as the Bookings list (owner and ops only).

import { notFound } from 'next/navigation';
import Link from 'next/link';
import { db } from '@/lib/db/client';
import { requireAgency } from '@/lib/auth/ctx';
import { can, proposalScope } from '@/lib/auth/permissions';
import { TEST_BOOKING_LABEL } from '@/lib/flags';
import { formatDateTimeIST, formatTripDate } from '@/lib/format';
import { statusLabel } from '@/lib/labels';
import { formatINR } from '@/lib/utils';
import { supplierRows, refsText } from '@/lib/bookings/rows';
import { Card, CardContent } from '@/components/ui/card';
import { Pill } from '@/components/ui/pill';
import { PageHeader } from '@/components/ui/page-header';
import { ButtonLink } from '@/components/ui/button';
import { SupplierItems } from '@/components/bookings/supplier-items';
import { VoucherLinks } from '@/components/bookings/voucher-links';
import { invoiceAvailable } from '@/lib/pdf/invoice-data';
import { ArrowLeft } from 'lucide-react';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Booking' };

const statusVariant: Record<string, 'success' | 'warning' | 'danger' | 'neutral'> = { CONFIRMED: 'success', PENDING: 'warning', CANCELLED: 'danger' };

interface Person { title?: string; name?: string; surname?: string }
interface Contact { salutation?: string; firstName?: string; lastName?: string; email?: string; phone?: string; flightNumber?: string }
const parse = <T,>(s: string | null): T | null => { try { return s ? (JSON.parse(s) as T) : null; } catch { return null; } };
const fullName = (p: Person) => [p.title, p.name, p.surname].filter(Boolean).join(' ');

export default async function BookingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requireAgency();
  const b = await db.booking.findFirst({
    where: { id, agencyId: actor.agencyId, proposal: proposalScope(actor) },
    include: { proposal: { select: { id: true, code: true, name: true, travelDate: true, lead: { select: { customerName: true, customerEmail: true } } } } },
  });
  if (!b) notFound();

  const showMoney = can(actor.role, 'cost.view');
  const seeWallet = can(actor.role, 'wallet.view');
  // Wallet charges and refunds are kept in rupees, whatever the selling currency.
  const fmt = formatINR;
  const [bookedBy, txns, tax] = await Promise.all([
    b.bookedById ? db.user.findFirst({ where: { id: b.bookedById, agencyId: actor.agencyId }, select: { name: true, email: true } }) : null,
    // Rows linked to this booking, plus older refunds that carried only the proposal code.
    seeWallet ? db.walletTxn.findMany({
      where: { agencyId: actor.agencyId, OR: [{ bookingId: b.id }, { bookingId: null, ref: b.proposal.code, createdAt: { gte: b.bookedAt } }] },
      orderBy: { createdAt: 'asc' }, take: 100,
    }) : [],
    db.agency.findUnique({ where: { id: actor.agencyId }, select: { gstin: true, gstPct: true } }),
  ]);
  const rooms = parse<{ rooms: Array<{ adults: Person[]; children: Person[] }> }>(b.guestsJson)?.rooms ?? [];
  const contact = parse<Contact>(b.contactJson);
  const items = supplierRows(b.supplierJson, { detail: true, money: showMoney });

  return (
    <div className="shell py-8 lg:py-10 space-y-6">
      <Link href="/bookings" className="inline-flex items-center gap-1 min-h-6 hit-area text-sm font-semibold text-crimson-700 hover:underline"><ArrowLeft className="w-4 h-4" />Bookings</Link>
      <PageHeader
        title={`Booking ${b.proposal.code}`}
        description={`${b.proposal.name}${b.proposal.lead?.customerName ? ` · ${b.proposal.lead.customerName}` : ''}`}
        actions={
          <>
            <ButtonLink href={`/itinerary/${b.proposal.id}/customize`} variant="secondary">Open trip</ButtonLink>
            <VoucherLinks proposalId={b.proposal.id} code={b.proposal.code} status={b.status} isTest={b.isTest} customerEmail={b.proposal.lead?.customerEmail} invoiceOn={!!tax && invoiceAvailable(tax)} />
          </>
        }
      />
      {b.isTest && <p role="note" className="rounded-md border-2 border-dashed border-warning-500 bg-amber-50 px-3 py-2 text-sm font-bold text-amber-900 text-center">{TEST_BOOKING_LABEL}</p>}

      <div className="grid gap-4 lg:grid-cols-3 items-start">
        <Card>
          <CardContent className="pt-5 space-y-2 text-sm">
            <p className="label">Booking</p>
            <p><Pill variant={statusVariant[b.status] ?? 'neutral'}>{statusLabel(b.status)}</Pill></p>
            <Line label="Travel" value={formatTripDate(b.proposal.travelDate)} />
            <Line label="Booked" value={formatDateTimeIST(b.bookedAt)} />
            {bookedBy && <Line label="Booked by" value={bookedBy.name || bookedBy.email} />}
            {b.pnrs && <Line label="Supplier refs" value={refsText(b.pnrs) ?? ''} mono />}
            {showMoney && !b.isTest && (
              <>
                <Line label="Charged to wallet" value={fmt(b.paidPaise)} money />
                {b.refundedPaise > 0n && <Line label="Refunded" value={fmt(b.refundedPaise)} money />}
                {b.refundedPaise > 0n && <Line label="Kept after refunds" value={fmt(b.paidPaise - b.refundedPaise)} money />}
              </>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardContent className="pt-5 space-y-3 text-sm">
            <p className="label">Travellers</p>
            {rooms.length ? (
              <ul className="space-y-1">
                {rooms.map((r, i) => (
                  <li key={i}><span className="text-[rgb(var(--text-secondary))]">Room {i + 1}: </span>{[...(r.adults ?? []), ...(r.children ?? [])].map(fullName).filter(Boolean).join(', ') || '—'}</li>
                ))}
              </ul>
            ) : (
              <p className="text-[rgb(var(--text-secondary))]">{items.some((x) => x.guests) ? 'Guest names are listed under each hotel below.' : 'No guest names were entered for this booking.'}</p>
            )}
            {contact && (
              <div>
                <p className="label mt-2">Lead passenger contact</p>
                <p>{[contact.salutation, contact.firstName, contact.lastName].filter(Boolean).join(' ')}</p>
                <p className="text-[rgb(var(--text-secondary))]">{[contact.email, contact.phone, contact.flightNumber ? `Flight ${contact.flightNumber}` : null].filter(Boolean).join(' · ')}</p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardContent className="pt-5 space-y-3">
          <p className="label">Items</p>
          {items.length ? (
            <SupplierItems bookingId={b.id} code={b.proposal.code} items={items} canManage={can(actor.role, 'booking.cancel')} isTest={b.isTest} inline showMoney={showMoney} />
          ) : (
            <p className="text-sm text-[rgb(var(--text-secondary))]">This booking has no supplier items. Its services are arranged by your agency.</p>
          )}
        </CardContent>
      </Card>

      {seeWallet && (
        <Card>
          <CardContent className="pt-5">
            <p className="label mb-2">Wallet movements</p>
            {txns.length === 0 ? (
              <p className="text-sm text-[rgb(var(--text-secondary))]">{b.isTest ? 'Test booking: nothing was charged.' : 'No wallet movements recorded for this booking.'}</p>
            ) : (
              <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Wallet movements">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left label border-b border-border">
                      <th className="py-2 pr-4 font-semibold">Date</th>
                      <th className="py-2 pr-4 font-semibold">Type</th>
                      <th className="py-2 pr-4 font-semibold">Note</th>
                      <th className="py-2 pr-4 font-semibold text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {txns.map((t) => (
                      <tr key={t.id} className="border-b border-border-subtle">
                        <td className="py-2 pr-4 font-mono text-[12.5px] whitespace-nowrap">{formatDateTimeIST(t.createdAt)}</td>
                        <td className="py-2 pr-4"><Pill variant={t.type === 'DEBIT' ? 'danger' : t.type === 'REFUND' ? 'warning' : 'success'}>{statusLabel(t.type)}</Pill></td>
                        <td className="py-2 pr-4 text-[rgb(var(--text-secondary))]">{t.note ?? '—'}</td>
                        <td className={`py-2 pr-4 money text-right whitespace-nowrap ${t.type === 'DEBIT' ? 'text-danger-500' : 'text-success-500'}`}>{t.type === 'DEBIT' ? '−' : '+'}{fmt(t.amountPaise)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function Line({ label, value, mono, money }: { label: string; value: string; mono?: boolean; money?: boolean }) {
  return (
    <p className="flex items-baseline justify-between gap-3">
      <span className="text-[rgb(var(--text-secondary))]">{label}</span>
      <span className={`text-right text-ink ${mono ? 'font-mono text-[12.5px] break-all' : ''} ${money ? 'money' : ''}`}>{value}</span>
    </p>
  );
}
