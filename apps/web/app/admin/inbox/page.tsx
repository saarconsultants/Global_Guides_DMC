import Link from 'next/link';
import { db } from '@/lib/db/client';
import { requireSuperAdmin } from '@/lib/auth/ctx';
import { PageHeader } from '@/components/ui/page-header';
import { Card, CardContent } from '@/components/ui/card';
import { Pill } from '@/components/ui/pill';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ActionForm } from '@/components/ui/action-form';
import { AdminPage, FilterChip, FilterRow } from '@/components/admin/admin-ui';
import { setGroupRequestStatusAction } from '@/app/actions/admin';
import { formatDateTimeIST, formatTripDate } from '@/lib/format';
import { formatINR } from '@/lib/utils';
import { platformAlertEmail } from '@/lib/flags';
import { Inbox, Mail, Phone } from 'lucide-react';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 50;
const STATUS: Record<string, { label: string; variant: 'info' | 'warning' | 'success' | 'neutral' }> = {
  NEW: { label: 'New', variant: 'info' },
  FOLLOWUP: { label: 'In progress', variant: 'warning' },
  QUOTED: { label: 'Quoted', variant: 'success' },
  LOST: { label: 'Closed', variant: 'neutral' },
};
const OPEN = ['NEW', 'FOLLOWUP'];
// 'adhoc-group' = requests saved before they were sent to Global Guides.
const SOURCE = { in: ['group_request', 'adhoc-group'] };

interface Props { searchParams: Promise<{ show?: string; page?: string }> }

export default async function GroupRequestsInbox({ searchParams }: Props) {
  await requireSuperAdmin();
  const sp = await searchParams;
  const showAll = sp.show === 'all';
  const page = Math.max(1, Math.min(10_000, parseInt(sp.page ?? '1', 10) || 1));

  // The platform's own status is the latest inbox.status audit row for the lead (default New). Lead.status
  // is the agency's CRM stage and is never read or written here.
  // shortcut: every request id and status change is loaded to filter and count; fine for thousands of
  // requests, move to a Lead.platformStatus column when the schema can change.
  const [all, changes] = await Promise.all([
    db.lead.findMany({ where: { source: SOURCE }, orderBy: { createdAt: 'desc' }, select: { id: true } }),
    db.adminAuditLog.findMany({ where: { action: 'inbox.status' }, orderBy: { createdAt: 'asc' }, select: { meta: true } }),
  ]);
  const statusOf = new Map<string, string>();
  for (const c of changes) {
    try { const m = JSON.parse(c.meta ?? '{}'); if (m.leadId && m.status in STATUS) statusOf.set(m.leadId, m.status); } catch { /* unreadable row */ }
  }
  const platformStatus = (id: string) => statusOf.get(id) ?? 'NEW';
  const openIds = all.filter((l) => OPEN.includes(platformStatus(l.id))).map((l) => l.id);
  const listed = showAll ? all.map((l) => l.id) : openIds;
  const total = listed.length, openCount = openIds.length, allCount = all.length;
  const pageIds = listed.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const rows = await db.lead.findMany({
    where: { id: { in: pageIds } }, orderBy: { createdAt: 'desc' },
    include: { agency: { select: { id: true, name: true, email: true, contact: true } }, notes: { orderBy: { createdAt: 'asc' }, take: 1, select: { body: true } } },
  });
  // Who asked: the agency user who sent the request (the lead's customer fields belong to the agency's traveller).
  const askerIds = [...new Set(rows.map((l) => l.createdById).filter((x): x is string => !!x))];
  const askers = new Map((askerIds.length ? await db.user.findMany({ where: { id: { in: askerIds } }, select: { id: true, name: true, email: true } }) : []).map((u) => [u.id, u]));
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const href = (o: { all?: boolean; page?: number }) => {
    const p = new URLSearchParams();
    if (o.all ?? showAll) p.set('show', 'all');
    if (o.page && o.page > 1) p.set('page', String(o.page));
    const q = p.toString();
    return `/admin/inbox${q ? `?${q}` : ''}`;
  };

  return (
    <AdminPage>
      <PageHeader
        title="Group requests"
        description={`Group quote requests from agencies. Each one is also emailed to ${platformAlertEmail()}. Reply to the requester directly, then set the status here.`}
        actions={<Pill variant={openCount ? 'info' : 'success'}>{openCount} open</Pill>}
      />

      <FilterRow label="Show">
        <FilterChip href={href({ all: false, page: 1 })} label="Open" active={!showAll} count={openCount} />
        <FilterChip href={href({ all: true, page: 1 })} label="All" active={showAll} count={allCount} />
      </FilterRow>

      {rows.length === 0 ? (
        <Card><CardContent className="pt-2">
          <EmptyState dense icon={<Inbox className="w-7 h-7" />} title={showAll ? 'No group requests yet' : 'No open group requests'} body={showAll ? 'Requests appear here as soon as someone sends one.' : 'Everything has been dealt with. Choose All to see older requests.'} />
        </CardContent></Card>
      ) : (
        <div className="space-y-3">
          {rows.map((l) => {
            const status = platformStatus(l.id);
            const st = STATUS[status]!;
            const asker = l.createdById ? askers.get(l.createdById) : undefined;
            const phone = l.agency.contact?.replace(/[^\d+]/g, '');
            const travellers = [l.adults ? `${l.adults} adult${l.adults === 1 ? '' : 's'}` : '', l.children ? `${l.children} child${l.children === 1 ? '' : 'ren'}` : ''].filter(Boolean).join(', ');
            const message = l.notes[0]?.body;
            return (
              <Card key={l.id}>
                <CardContent className="pt-5">
                  <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Pill variant={st.variant}>{st.label}</Pill>
                        <span className="text-[12.5px] text-[rgb(var(--text-secondary))]">{formatDateTimeIST(l.createdAt)}</span>
                        <span className="text-[12.5px] text-[rgb(var(--text-secondary))]">from <Link href={`/admin/agencies/${l.agency.id}` as any} className="text-crimson-700 hover:underline">{l.agency.name}</Link></span>
                      </div>
                      <h2 className="text-[16px] font-bold text-ink break-words">{l.customerName}</h2>
                      <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-1 text-[13px]">
                        {l.destinations && <div><dt className="inline font-semibold text-ink-soft">Destination: </dt><dd className="inline">{l.destinations.split(',').map((d) => d.trim()).filter(Boolean).join(', ')}</dd></div>}
                        {l.travelDate && <div><dt className="inline font-semibold text-ink-soft">Travel date: </dt><dd className="inline">{formatTripDate(l.travelDate)}{l.nights ? ` · ${l.nights} nights` : ''}</dd></div>}
                        {travellers && <div><dt className="inline font-semibold text-ink-soft">Travellers: </dt><dd className="inline">{travellers}</dd></div>}
                        {l.budgetPaise != null && l.budgetPaise > 0n && <div><dt className="inline font-semibold text-ink-soft">Budget: </dt><dd className="inline money">{formatINR(l.budgetPaise)}</dd></div>}
                      </dl>
                      {message && <p className="whitespace-pre-wrap break-words rounded-md bg-surface-2 border border-border-subtle px-3 py-2 text-[13px] text-ink-soft">{message}</p>}
                      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px]">
                        <span className="text-ink-soft">Requested by <span className="font-semibold text-ink">{asker ? asker.name || asker.email : l.agency.name}</span></span>
                        {(asker?.email || l.agency.email) && <a href={`mailto:${asker?.email || l.agency.email}`} className="inline-flex items-center gap-1.5 min-h-8 text-crimson-700 hover:underline"><Mail className="w-3.5 h-3.5" aria-hidden />{asker?.email || l.agency.email}</a>}
                        {phone && <a href={`tel:${phone}`} className="inline-flex items-center gap-1.5 min-h-8 text-crimson-700 hover:underline"><Phone className="w-3.5 h-3.5" aria-hidden />{l.agency.contact}</a>}
                      </div>
                    </div>
                    <ActionForm action={setGroupRequestStatusAction.bind(null, l.id)} success="Status saved" className="flex flex-col gap-2 shrink-0 w-full lg:w-48">
                      <select name="status" defaultValue={status} aria-label={`Status of the request from ${l.customerName}`} className="control">
                        {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                      </select>
                      <Button size="sm" variant="secondary">Save status</Button>
                    </ActionForm>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {pages > 1 && (
        <nav aria-label="Request pages" className="flex items-center justify-between gap-3 text-sm">
          {page > 1 ? <Link href={href({ page: page - 1 }) as any} className="inline-flex items-center min-h-8 font-semibold text-crimson-700 hover:underline">Newer</Link> : <span />}
          <span className="text-[rgb(var(--text-secondary))]">Page {page} of {pages}</span>
          {page < pages ? <Link href={href({ page: page + 1 }) as any} className="inline-flex items-center min-h-8 font-semibold text-crimson-700 hover:underline">Older</Link> : <span />}
        </nav>
      )}
    </AdminPage>
  );
}
