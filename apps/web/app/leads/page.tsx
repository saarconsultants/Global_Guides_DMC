import { SUPPORT_WHATSAPP } from '@/lib/contact';
import type { Metadata } from 'next';
import { Card, CardContent } from '@/components/ui/card';
import { ButtonLink } from '@/components/ui/button';
import { Pill } from '@/components/ui/pill';
import { LEAD_STATUSES, LEAD_STATUS_VARIANT, statusLabel } from '@/lib/labels';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState } from '@/components/ui/empty-state';
import { StatCard } from '@/components/ui/stat-card';
import { listLeads, leadStats } from '@/lib/db/proposals';
import { requireAgency } from '@/lib/auth/ctx';
import { can } from '@/lib/auth/permissions';
import { db } from '@/lib/db/client';
import { formatDateIST, formatTripDate, todayIST } from '@/lib/format';
import { followUpDueCutoff } from '@/lib/leads/form';
import { leadFilter, type LeadSearchParams } from '@/lib/leads/filter';
import { getDisplayMoney } from '@/lib/money-server';
import { LeadActions } from '@/components/leads/lead-actions';
import { NewLeadDialog } from '@/components/leads/new-lead-dialog';
import { AutoSubmitDate } from '@/components/leads/auto-submit-date';
import { leadFormValues } from '@/lib/leads/form';
import { ClipboardList, Download, HelpCircle, Sparkles, ChevronLeft, ChevronRight } from 'lucide-react';
import { FilterBar, FilterChip } from '@/components/ui/filter-bar';
import Link from 'next/link';
import { RouteCode } from '@/components/ui/pass';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Leads' };

type SP = LeadSearchParams & { page?: string };

export default async function LeadsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const { fmt } = await getDisplayMoney();
  const actor = await requireAgency();
  const sp = await searchParams;
  const page = Math.max(1, parseInt(sp.page ?? '1', 10) || 1);
  const [list, stats, team] = await Promise.all([
    listLeads({ ...leadFilter(sp, actor.userId), page }),
    leadStats(),
    db.user.findMany({ where: { agencyId: actor.agencyId }, select: { id: true, name: true, email: true }, orderBy: { createdAt: 'asc' } }),
  ]);
  const { rows, total: matching, pageSize } = list;
  const pages = Math.max(1, Math.ceil(matching / pageSize));
  // Headline numbers count every lead, whatever the search or filter below.
  const { total, booked: converted, lastAt } = stats;
  const convRate = total > 0 ? Math.round((converted / total) * 100) : 0;
  const dueCut = followUpDueCutoff(todayIST());
  const isDue = (l: (typeof rows)[number]) => !!l.followUpAt && l.followUpAt <= dueCut && l.status !== 'BOOKED' && l.status !== 'LOST';
  const canDelete = actor.role === 'AGENCY_OWNER';
  const filtered = Boolean(sp.q || sp.status || sp.due || sp.mine || sp.from || sp.to);

  const kpis = [
    { l: 'Total leads',  v: String(total),     s: 'all-time' },
    { l: 'Converted',    v: String(converted), s: 'now booked' },
    { l: 'Conv. rate',   v: total ? `${convRate}%` : '—', s: 'booked / total' },
    { l: 'Last lead',    v: lastAt ? formatDateIST(lastAt) : '—', s: 'most recent' },
  ];

  // Keeps the other filters when a chip is switched on or off; a filter change goes back to page 1.
  const href = (over: Partial<SP>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...sp, page: undefined, ...over })) if (v) q.set(k, v);
    const s = q.toString();
    return s ? `/leads?${s}` : '/leads';
  };
  const exportHref = `/api/export/leads${href({}).slice('/leads'.length)}`;
  const teamOptions = team.map((u) => ({ id: u.id, name: u.name ?? u.email }));

  return (
    <div className="shell py-8 lg:py-10 space-y-6">
      <PageHeader
        title="My leads"
        description={actor.role === 'COUNSELLOR' ? 'Enquiries you added, were assigned, or quoted for.' : 'Every enquiry, proposal request, and customer interaction in one place.'}
        actions={
          <>
            <ButtonLink href={`${SUPPORT_WHATSAPP}?text=Hi%20Global%20Guides%20ops%2C%20I%20need%20help%20with%20a%20lead.`} target="_blank" rel="noreferrer" variant="ghost" className="gap-1.5"><HelpCircle className="w-4 h-4" aria-hidden />I need help</ButtonLink>
            <ButtonLink href="/itinerary/new" variant="secondary" className="gap-1.5"><Sparkles className="w-4 h-4" aria-hidden />New trip</ButtonLink>
            <NewLeadDialog team={can(actor.role, 'lead.viewAll') ? teamOptions : []} currentUserId={actor.userId} />
          </>
        }
      />

      <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">
        {kpis.map((k) => <StatCard key={k.l} label={k.l} value={k.v} sub={k.s} />)}
      </div>

      <Card>
        <CardContent className="pt-5 space-y-3">
          <FilterBar
            action="/leads"
            q={sp.q}
            searchLabel="Search leads"
            searchPlaceholder="Search by customer name, email, phone or destination…"
            status={{ value: sp.status, label: 'Filter by stage', options: [{ value: '', label: 'All stages' }, ...LEAD_STATUSES.map((s) => ({ value: s, label: statusLabel(s) }))] }}
            keep={{ due: sp.due, mine: sp.mine }}
            clearHref="/leads"
          >
            <FilterChip href={href({ due: sp.due === '1' ? undefined : '1' })} active={sp.due === '1'}>Follow-ups due</FilterChip>
            <FilterChip href={href({ mine: sp.mine === '1' ? undefined : '1' })} active={sp.mine === '1'}>Mine</FilterChip>
          </FilterBar>
          <form method="GET" action="/leads" className="flex flex-wrap items-center gap-2 text-[13px] text-[rgb(var(--text-secondary))]">
            {(['q', 'status', 'due', 'mine'] as const).map((k) => sp[k] ? <input key={k} type="hidden" name={k} value={sp[k]} /> : null)}
            <span>Created from</span>
            <AutoSubmitDate name="from" defaultValue={sp.from} label="Created from" />
            <span>to</span>
            <AutoSubmitDate name="to" defaultValue={sp.to} label="Created to" />
            <noscript><button type="submit" className="underline">Apply</button></noscript>
            {(sp.from || sp.to) && <Link href={href({ from: undefined, to: undefined }) as any} className="font-semibold text-navy-700 hover:underline">Any date</Link>}
            <a href={exportHref} className="ml-auto inline-flex items-center gap-1.5 font-semibold text-crimson-700 hover:underline min-h-6 hit-area"><Download className="w-3.5 h-3.5" aria-hidden />Download CSV</a>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="pt-2">
          {rows.length === 0 ? (
            filtered ? (
              <EmptyState
                icon={<ClipboardList className="w-7 h-7" />}
                title="No leads match"
                body="Try a different name, phone number, stage or date."
                primary={{ label: 'Clear filters', href: '/leads' }}
              />
            ) : (
              <EmptyState
                icon={<ClipboardList className="w-7 h-7" />}
                title="No leads yet"
                body="Add an enquiry with New lead, or save a trip as a proposal and its customer appears here."
                primary={{ label: 'Build a trip', href: '/itinerary/new' }}
                secondary={{ label: 'Browse packages', href: '/suggested' }}
              />
            )
          ) : (
            <>
            {/* Phones: stacked cards instead of a sideways-scrolling table. */}
            <ul className="md:hidden divide-y divide-border-subtle">
              {rows.map((l) => {
                const latest = l.proposals.find((p) => p.status !== 'SUPERSEDED') ?? l.proposals[0];
                return (
                  <li key={l.id} className="py-4 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <Link href={`/leads/${l.id}` as any} className="inline-flex items-center min-h-6 hit-area font-bold text-ink hover:text-crimson-700 break-words">{l.customerName}</Link>
                        {l.customerPhone && <div className="text-[12.5px] text-[rgb(var(--text-secondary))]">{l.customerPhone}</div>}
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <Pill variant={LEAD_STATUS_VARIANT[l.status] ?? 'neutral'}>{statusLabel(l.status)}</Pill>
                        {isDue(l) && <Pill variant="live">Follow up</Pill>}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-[rgb(var(--text-secondary))]">
                      <RouteCode codes={l.destinations.split(',').map((c) => c.trim()).filter(Boolean)} />
                      {l.originCity && <span>from {l.originCity}</span>}
                    </div>
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-[12.5px] tnum">
                      <span className="text-[rgb(var(--text-secondary))]">
                        Travel <span className="font-mono text-ink">{l.travelDate ? formatTripDate(l.travelDate) : '—'}</span>
                        {l.nights != null && <> · {l.nights}N</>} · Created <span className="font-mono">{formatDateIST(l.createdAt)}</span>
                        {l.followUpAt && <> · Follow up <span className="font-mono">{formatTripDate(l.followUpAt)}</span></>}
                      </span>
                      {latest && <span><span className="font-mono text-[12px] font-bold">{latest.code}</span> <span className="money font-bold">{fmt(latest.pricePaise)}</span></span>}
                    </div>
                    {l.assignee && <div className="text-[12.5px] text-[rgb(var(--text-secondary))]">Looked after by {l.assignee.id === actor.userId ? 'you' : (l.assignee.name ?? l.assignee.email)}</div>}
                    <LeadActions
                      lead={{ id: l.id, ...leadFormValues(l) }}
                      latestProposalId={latest?.id ?? null}
                      quoteCount={l.proposals.length}
                      deleteLocked={l.proposals.some((p) => p.status === 'ACCEPTED' || p.status === 'BOOKED')}
                      canDelete={canDelete}
                    />
                  </li>
                );
              })}
            </ul>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-[13.5px] tnum">
                <thead>
                  <tr className="text-left label border-b border-border">
                    <th className="py-3 pr-4 font-bold">Customer</th>
                    <th className="py-3 pr-4 font-bold">Created</th>
                    <th className="py-3 pr-4 font-bold">Trip</th>
                    <th className="py-3 pr-4 font-bold">Travel</th>
                    <th className="py-3 pr-4 font-bold">Stage</th>
                    <th className="py-3 pr-4 font-bold">Follow up</th>
                    <th className="py-3 pr-4 font-bold">Looked after by</th>
                    <th className="py-3 pr-4 font-bold">Latest quote</th>
                    <th className="py-3 pl-4 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((l) => {
                    const latest = l.proposals.find((p) => p.status !== 'SUPERSEDED') ?? l.proposals[0];
                    return (
                      <tr key={l.id} className="border-b border-border-subtle hover:bg-surface-2 transition-colors">
                        <td className="py-3 pr-4">
                          <Link href={`/leads/${l.id}` as any} className="font-bold text-ink hover:text-crimson-700">{l.customerName}</Link>
                          {l.customerPhone && <div className="text-[12.5px] text-[rgb(var(--text-secondary))]">{l.customerPhone}</div>}
                        </td>
                        <td className="py-3 pr-4 font-mono text-[12.5px] whitespace-nowrap text-[rgb(var(--text-secondary))]">{formatDateIST(l.createdAt)}</td>
                        <td className="py-3 pr-4">
                          <RouteCode codes={l.destinations.split(',').map((c) => c.trim()).filter(Boolean)} />
                          {l.originCity && <div className="mt-1 text-[12px] text-[rgb(var(--text-secondary))]">from {l.originCity}</div>}
                        </td>
                        <td className="py-3 pr-4 font-mono text-[12.5px] whitespace-nowrap">{l.travelDate ? formatTripDate(l.travelDate) : '—'}{l.nights != null && <span className="text-[rgb(var(--text-secondary))]"> · {l.nights}N</span>}</td>
                        <td className="py-3 pr-4"><Pill variant={LEAD_STATUS_VARIANT[l.status] ?? 'neutral'}>{statusLabel(l.status)}</Pill></td>
                        <td className="py-3 pr-4 font-mono text-[12.5px] whitespace-nowrap">
                          {l.followUpAt ? (isDue(l) ? <Pill variant="live">{formatTripDate(l.followUpAt)}</Pill> : formatTripDate(l.followUpAt)) : <span className="text-[rgb(var(--text-tertiary))]">—</span>}
                        </td>
                        <td className="py-3 pr-4 text-[rgb(var(--text-secondary))]">{l.assignee ? (l.assignee.id === actor.userId ? 'You' : (l.assignee.name ?? l.assignee.email)) : '—'}</td>
                        <td className="py-3 pr-4">{latest ? <span><span className="font-mono text-[12px] font-bold">{latest.code}</span> <span className="money">{fmt(latest.pricePaise)}</span></span> : <span className="text-[rgb(var(--text-tertiary))]">—</span>}</td>
                        <td className="py-3 pl-4">
                          <LeadActions
                            lead={{ id: l.id, ...leadFormValues(l) }}
                            latestProposalId={latest?.id ?? null}
                            quoteCount={l.proposals.length}
                            deleteLocked={l.proposals.some((p) => p.status === 'ACCEPTED' || p.status === 'BOOKED')}
                            canDelete={canDelete}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {pages > 1 && (
              <nav aria-label="Pages" className="flex items-center justify-between gap-3 pt-4 text-[13px]">
                <span className="text-[rgb(var(--text-secondary))] tnum">Page {page} of {pages} · {matching} leads</span>
                <div className="flex items-center gap-2">
                  {page > 1 && <Link href={href({ page: page - 1 > 1 ? String(page - 1) : undefined }) as any} className="inline-flex items-center gap-1 min-h-11 sm:min-h-9 px-3 rounded-md border border-border font-semibold hover:border-border-strong"><ChevronLeft className="w-4 h-4" aria-hidden />Previous</Link>}
                  {page < pages && <Link href={href({ page: String(page + 1) }) as any} className="inline-flex items-center gap-1 min-h-11 sm:min-h-9 px-3 rounded-md border border-border font-semibold hover:border-border-strong">Next<ChevronRight className="w-4 h-4" aria-hidden /></Link>}
                </div>
              </nav>
            )}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
