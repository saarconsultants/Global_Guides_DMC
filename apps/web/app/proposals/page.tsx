import Link from 'next/link';
import { Card, CardContent } from '@/components/ui/card';
import { Pill } from '@/components/ui/pill';
import { statusLabel } from '@/lib/labels';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState } from '@/components/ui/empty-state';
import { ButtonLink } from '@/components/ui/button';
import { listProposals, proposalValidUntil } from '@/lib/db/proposals';
import { db } from '@/lib/db/client';
import { requireAgency } from '@/lib/auth/ctx';
import { can } from '@/lib/auth/permissions';
import { emailIsLive } from '@/lib/email/resend';
import { formatTripDate, formatDateIST, todayIST } from '@/lib/format';
import { getDisplayMoney } from '@/lib/money-server';
import { formatDateRange } from '@/lib/utils';
import { FileText, ExternalLink, Copy, Download, GitBranch, FileCheck, Trash2, ChevronLeft, ChevronRight } from 'lucide-react';
import { FilterBar, FilterChip } from '@/components/ui/filter-bar';
import { duplicateProposalAction } from '@/app/actions/duplicate-proposal';
import { deleteDraftAction } from '@/app/actions/delete-proposal';
import { reviseProposalAction } from '@/app/actions/revise-proposal';
import { BookTripModal } from '@/components/bookings/book-trip';
import { RowSubmitButton } from '@/components/common/row-submit-button';
import { PaymentStatus } from '@/components/payments/payment-status';
import { razorpayEnabled } from '@/lib/flags';
import { EmailCustomerButton, CopyWhatsAppButton, CopyLinkButton } from '@/components/proposals/share-actions';
import { ActionForm } from '@/components/ui/action-form';

const BOOKABLE = ['SENT', 'VIEWED', 'ACCEPTED'];
const OPEN = ['DRAFT', 'SENT', 'VIEWED'];

export const dynamic = 'force-dynamic';
// "Email to customer" renders the proposal PDF inside its server action.
export const maxDuration = 30;

const statusVariant: Record<string, 'neutral' | 'info' | 'success' | 'warning' | 'danger'> = {
  DRAFT: 'neutral', SENT: 'info', VIEWED: 'info', ACCEPTED: 'success', BOOKED: 'success', DECLINED: 'danger', SUPERSEDED: 'neutral',
};

export const metadata = { title: 'Proposals' };

type SP = { q?: string; status?: string; mine?: string; page?: string };

/** /proposals with the given filters; empty values dropped. */
function hrefWith(sp: SP, patch: Partial<SP>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...sp, ...patch })) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `/proposals?${s}` : '/proposals';
}

export default async function ProposalsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const actor = await requireAgency();
  const seesAll = can(actor.role, 'proposal.viewAll');
  const page = Math.max(1, parseInt(sp.page ?? '1', 10) || 1);
  const [{ fmt }, list, agency, shares] = await Promise.all([
    getDisplayMoney(),
    listProposals({ q: sp.q, status: sp.status, mine: seesAll && sp.mine === '1', page }),
    db.agency.findUnique({ where: { id: actor.agencyId }, select: { quoteValidityDays: true } }),
    // Hotel compare links, so a link can be found again after the share dialog is closed.
    db.hotelShare.findMany({
      where: { agencyId: actor.agencyId, ...(seesAll ? {} : { createdById: actor.userId }) },
      orderBy: { createdAt: 'desc' }, take: 10,
      select: { token: true, cityName: true, checkIn: true, checkOut: true, guests: true, createdAt: true, viewedAt: true },
    }),
  ]);
  const { rows, total, pageSize } = list;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const filtered = !!(sp.q || sp.status || sp.mine);
  const today = todayIST();
  const now = new Date();
  const decorated = rows.map((p) => ({
    ...p,
    expired: OPEN.includes(p.status) && proposalValidUntil(p, agency?.quoteValidityDays) < now,
    past: p.travelDate.toISOString().slice(0, 10) < today,
  }));
  const emailOn = emailIsLive();

  return (
    <div className="shell py-8 lg:py-10 space-y-6">
      <PageHeader
        title={seesAll ? 'Proposals' : 'My proposals'}
        description={seesAll ? 'Every proposal your agency has prepared. Open one by its number. Status updates when the customer opens, accepts or declines.' : 'Proposals you prepared or that belong to your leads. Open one by its number. Status updates when the customer opens, accepts or declines.'}
        actions={<ButtonLink href="/itinerary/new" variant="secondary">New trip</ButtonLink>}
      />

      <Card>
        <CardContent className="pt-5">
          <FilterBar
            action="/proposals"
            q={sp.q}
            searchLabel="Search proposals"
            searchPlaceholder="Search code, customer, phone or place"
            status={{ value: sp.status, label: 'Filter by status', options: [{ value: '', label: 'All statuses' }, ...Object.keys(statusVariant).map((s) => ({ value: s, label: statusLabel(s) })), { value: 'EXPIRED', label: 'Quote expired' }] }}
            keep={{ mine: sp.mine }}
            clearHref="/proposals"
          >
            {seesAll && <FilterChip href={hrefWith(sp, { mine: sp.mine === '1' ? undefined : '1', page: undefined })} active={sp.mine === '1'}>Mine</FilterChip>}
          </FilterBar>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="pt-2">
          {rows.length === 0 ? (
            filtered ? (
              <EmptyState
                icon={<FileText className="w-7 h-7" />}
                title="No proposals match"
                body="Try a different search or clear the filters."
                primary={{ label: 'Clear filters', href: '/proposals' }}
              />
            ) : (
              <EmptyState
                icon={<FileText className="w-7 h-7" />}
                title="No proposals yet"
                body="Build a trip and click Save as proposal. Your saved proposals appear here, with status updates when your customer opens the link."
                primary={{ label: 'Build a proposal', href: '/itinerary/new' }}
                secondary={{ label: 'See templates', href: '/suggested' }}
              />
            )
          ) : (
            <>
            {/* Phones: stacked cards. Tables would scroll sideways and hide columns at 390px. */}
            <ul className="md:hidden divide-y divide-border-subtle">
              {decorated.map((p) => (
                <li key={p.id} className="py-4 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link href={`/itinerary/${p.id}/customize` as any} className="inline-flex items-center min-h-6 hit-area font-mono text-[12.5px] font-bold text-crimson-700 hover:underline">{p.code}</Link>
                      {p.version > 1 && <span className="ml-1.5 text-[10px] text-[rgb(var(--text-tertiary))]">v{p.version}</span>}
                      <div className="font-bold text-ink truncate">{p.lead?.customerName ?? '—'}</div>
                      <div className="text-[13px] text-[rgb(var(--text-secondary))] break-words">{p.name}</div>
                      {seesAll && p.ownerUser && <div className="text-[12px] text-[rgb(var(--text-tertiary))]">By {p.ownerUser.name ?? p.ownerUser.email}</div>}
                    </div>
                    <StatusPills p={p} />
                  </div>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-[12.5px] tnum">
                    <span className="text-[rgb(var(--text-secondary))]">Travel <span className="font-mono text-ink">{formatTripDate(p.travelDate)}</span> · Created <span className="font-mono">{formatDateIST(p.createdAt)}</span></span>
                    <span className="money font-bold text-[13.5px]">{fmt(p.pricePaise)}</span>
                  </div>
                  <ProposalActions p={p} emailOn={emailOn} walletBalance={actor.agency?.walletPaise ?? 0n} creditLimit={actor.agency?.creditLimitPaise ?? 0n} stacked />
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
                    <th className="py-3 pr-4 font-bold">Created</th>
                    <th className="py-3 pr-4 font-semibold text-right">Price</th>
                    <th className="py-3 pr-4 font-bold">Status</th>
                    <th className="py-3 pr-4 font-bold">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {decorated.map((p) => (
                    <tr key={p.id} className="border-b border-border-subtle hover:bg-surface-2 transition-colors group align-top">
                      <td className="py-3 pr-4 font-mono text-[12.5px] font-bold whitespace-nowrap">
                        <Link href={`/itinerary/${p.id}/customize` as any} className="text-crimson-700 hover:underline">{p.code}</Link>
                        {p.version > 1 && <span className="ml-1.5 text-[10px] text-[rgb(var(--text-tertiary))]">v{p.version}</span>}
                      </td>
                      <td className="py-3 pr-4">
                        <div className="font-bold text-ink">{p.lead?.customerName ?? '—'}</div>
                        {seesAll && p.ownerUser && <div className="text-[12px] text-[rgb(var(--text-tertiary))]">By {p.ownerUser.name ?? p.ownerUser.email}</div>}
                      </td>
                      <td className="py-3 pr-4 text-[rgb(var(--text-secondary))]">{p.name}</td>
                      <td className="py-3 pr-4 font-mono text-[12.5px] whitespace-nowrap">{formatTripDate(p.travelDate)}</td>
                      <td className="py-3 pr-4 font-mono text-[12.5px] whitespace-nowrap text-[rgb(var(--text-secondary))]">{formatDateIST(p.createdAt)}</td>
                      <td className="py-3 pr-4 money text-right">{fmt(p.pricePaise)}</td>
                      <td className="py-3 pr-4"><StatusPills p={p} /></td>
                      <td className="py-3 pr-4 min-w-[32rem]">
                        <ProposalActions p={p} emailOn={emailOn} walletBalance={actor.agency?.walletPaise ?? 0n} creditLimit={actor.agency?.creditLimitPaise ?? 0n} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {pages > 1 && (
              <nav aria-label="Pages" className="flex items-center justify-between gap-3 pt-4 text-[13px]">
                <span className="text-[rgb(var(--text-secondary))] tnum">Page {page} of {pages} · {total} proposals</span>
                <div className="flex items-center gap-2">
                  {page > 1 && <Link href={hrefWith(sp, { page: page - 1 > 1 ? String(page - 1) : undefined }) as any} className="inline-flex items-center gap-1 min-h-11 sm:min-h-9 px-3 rounded-md border border-border font-semibold hover:border-border-strong"><ChevronLeft className="w-4 h-4" aria-hidden />Previous</Link>}
                  {page < pages && <Link href={hrefWith(sp, { page: String(page + 1) }) as any} className="inline-flex items-center gap-1 min-h-11 sm:min-h-9 px-3 rounded-md border border-border font-semibold hover:border-border-strong">Next<ChevronRight className="w-4 h-4" aria-hidden /></Link>}
                </div>
              </nav>
            )}
            </>
          )}
        </CardContent>
      </Card>

      {shares.length > 0 && !filtered && page === 1 && (
        <Card id="shared-hotels" className="scroll-mt-24">
          <CardContent className="pt-5">
            <h2 className="text-[15px] font-bold text-ink">Hotel options you shared</h2>
            <p className="text-[13px] text-[rgb(var(--text-secondary))] mt-0.5">The latest compare links sent from Hotels. Copy one to send it again.</p>
            <ul className="mt-3 divide-y divide-border-subtle">
              {shares.map((s) => (
                <li key={s.token} className="py-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[13px]">
                  <span className="min-w-0">
                    <span className="font-bold text-ink">{s.cityName}</span> · <span className="font-mono tnum">{formatDateRange(s.checkIn, s.checkOut)}</span> · {s.guests}
                    <span className="block text-[12px] text-[rgb(var(--text-tertiary))]">Shared {formatDateIST(s.createdAt)}{s.viewedAt ? ` · Opened ${formatDateIST(s.viewedAt)}` : ' · Not opened yet'}</span>
                  </span>
                  <span className="inline-flex items-center gap-3">
                    <a href={`/p/hotels/${s.token}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 min-h-6 hit-area text-xs text-crimson-700 hover:underline">Open <ExternalLink className="w-3 h-3" aria-hidden /></a>
                    <CopyLinkButton path={`/p/hotels/${s.token}`} />
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

type ProposalRow = Awaited<ReturnType<typeof listProposals>>['rows'][number] & { expired: boolean; past: boolean };

function StatusPills({ p }: { p: ProposalRow }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <Pill variant={statusVariant[p.status] ?? 'neutral'}>{statusLabel(p.status)}</Pill>
      {p.expired && <Pill variant="warning">Quote expired</Pill>}
      {p.changesRequestedAt && !['SUPERSEDED', 'DECLINED', 'BOOKED'].includes(p.status) && <Pill variant="warning">Changes asked</Pill>}
    </span>
  );
}

/** Row actions, shared by the desktop table and the phone card list. */
function ProposalActions({ p, emailOn, walletBalance, creditLimit, stacked }: { p: ProposalRow; emailOn: boolean; walletBalance: bigint | number; creditLimit: bigint | number; stacked?: boolean }) {
  const shareable = p.status !== 'SUPERSEDED' && p.status !== 'DECLINED';
  return (
    <div className={`flex flex-wrap items-center ${stacked ? 'gap-x-4 gap-y-1 pt-1' : 'gap-3'}`}>
      {/* The wrapper shows counsellors "Ask your agency owner or ops to book." instead of the button. */}
      {BOOKABLE.includes(p.status) && !p.past && (
        <BookTripModal
          proposalId={p.id}
          code={p.code}
          tripName={p.name}
          customerName={p.lead?.customerName}
          netCostPaise={Number(p.netCostPaise)}
          balancePaise={Number(walletBalance)}
          creditLimitPaise={Number(creditLimit)}
          accepted={p.status === 'ACCEPTED'}
          variant="link"
        />
      )}
      <PaymentStatus proposalId={p.id} status={p.status} pricePaise={Number(p.pricePaise)} paidPaise={Number(p.paidPaise)} depositPaise={p.depositPaise === null ? null : Number(p.depositPaise)} online={razorpayEnabled()} />
      {p.status === 'BOOKED' && (
        <a href={`/api/booking-voucher/${p.id}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 min-h-6 hit-area text-xs font-semibold text-success-600 hover:underline" title="Download booking voucher"><FileCheck className="w-3 h-3" aria-hidden />Voucher</a>
      )}
      {/* Always visible: hidden-until-hover actions were missed by agents. */}
      <div className="inline-flex flex-wrap items-center gap-3">
        <a href={`/p/${p.shareToken}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 min-h-6 hit-area text-xs text-crimson-700 hover:underline" title="Open the customer link (your own visits are not counted as customer views)">
          Customer link <ExternalLink className="w-3 h-3" aria-hidden />
        </a>
        {shareable && <CopyLinkButton path={`/p/${p.shareToken}`} proposalId={p.id} />}
        {shareable && emailOn && p.lead?.customerEmail && <EmailCustomerButton proposalId={p.id} email={p.lead.customerEmail} />}
        {shareable && <CopyWhatsAppButton proposalId={p.id} shareToken={p.shareToken} code={p.code} customerName={p.lead?.customerName} />}
        <a href={`/api/proposal-pdf/${p.id}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 min-h-6 hit-area text-xs text-[rgb(var(--text-secondary))] hover:text-crimson-700" title="Download branded PDF"><Download className="w-3 h-3" aria-hidden />PDF</a>
        {/* Revising retires the original, which would hide a booked trip's voucher. */}
        {p.status !== 'BOOKED' && p.status !== 'SUPERSEDED' && (
          <ActionForm
            action={reviseProposalAction.bind(null, p.id)}
            className="inline"
            confirm={`Create version ${p.version + 1} of ${p.code}? ${p.code} will be closed and its customer link will open the new version.${p.status === 'ACCEPTED' ? ' The customer accepted this version, so they will need to accept the new one.' : ''} To make a small change, open the proposal and save it instead.`}
          >
            <RowSubmitButton icon={<GitBranch className="w-3 h-3" />} label="Revise" title={`Create version ${p.version + 1}. The customer's link will open the new version.`} />
          </ActionForm>
        )}
        {p.status === 'DRAFT' && !p.sentAt && !p.firstViewedAt && p.version === 1 && (
          <ActionForm action={deleteDraftAction.bind(null, p.id)} className="inline" destructive confirmLabel="Delete draft" confirm={`Delete draft ${p.code}? This cannot be undone. The lead is kept.`}>
            <RowSubmitButton icon={<Trash2 className="w-3 h-3" />} label="Delete" pendingLabel="Deleting…" title="Delete this draft" />
          </ActionForm>
        )}
        <form action={duplicateProposalAction.bind(null, p.id)} className="inline">
          <RowSubmitButton icon={<Copy className="w-3 h-3" />} label="Duplicate" pendingLabel="Duplicating…" title="Duplicate as a new draft for a new customer" />
        </form>
      </div>
    </div>
  );
}
