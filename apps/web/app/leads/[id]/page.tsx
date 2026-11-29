import { db } from '@/lib/db/client';
import { SendProposalLink } from '@/components/proposals/share-actions';
import { Card, CardContent } from '@/components/ui/card';
import { Pill } from '@/components/ui/pill';
import { LEAD_STATUSES, LEAD_STATUS_VARIANT, leadSourceLabel, statusLabel } from '@/lib/labels';
import { Button, ButtonLink, buttonVariants } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState } from '@/components/ui/empty-state';
import { requireAgency, getActor } from '@/lib/auth/ctx';
import { can, leadScope } from '@/lib/auth/permissions';
import { formatDateIST, formatDateTimeIST, formatInr, formatTripDate, todayIST } from '@/lib/format';
import { waNumber } from '@/lib/utils';
import { followUpDueCutoff, leadFormValues } from '@/lib/leads/form';
import { getDisplayMoney } from '@/lib/money-server';
import { assignLeadAction, setLeadFollowUpAction, setLeadStatusAction } from '@/app/actions/leads';
import { notFound } from 'next/navigation';
import { headers } from 'next/headers';
import { RouteCode } from '@/components/ui/pass';
import Link from 'next/link';
import { ArrowLeft, Mail, Phone, FileText, ExternalLink, MessageCircle, Sparkles } from 'lucide-react';
import { LeadNotesPanel } from '@/components/leads/notes-panel';
import { LeadActions } from '@/components/leads/lead-actions';
import { ActionForm } from '@/components/ui/action-form';

export const dynamic = 'force-dynamic';

const proposalStatusVariant: Record<string, 'info' | 'neutral' | 'success' | 'danger'> = {
  DRAFT: 'neutral', SENT: 'info', VIEWED: 'info', ACCEPTED: 'success', BOOKED: 'success', DECLINED: 'danger', SUPERSEDED: 'neutral',
};

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const actor = await getActor();
  if (!actor?.agencyId) return { title: 'Lead' };
  const lead = await db.lead.findFirst({ where: { id: (await params).id, agencyId: actor.agencyId, ...leadScope(actor) }, select: { customerName: true } }).catch(() => null);
  return { title: lead?.customerName ? `${lead.customerName} · Lead` : 'Lead' };
}

export default async function LeadDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { fmt } = await getDisplayMoney();
  const actor = await requireAgency();
  const { id } = await params;
  // Lead + notes in parallel (notes are discarded if the lead isn't one this person may see).
  // Proposals: list columns only, not the itinerary JSON.
  const [lead, noteRows, team] = await Promise.all([
    db.lead.findFirst({
      where: { id, agencyId: actor.agencyId, ...leadScope(actor) },
      include: {
        assignee: { select: { id: true, name: true, email: true } },
        proposals: { orderBy: { createdAt: 'desc' }, select: { id: true, code: true, name: true, status: true, pricePaise: true, shareToken: true, createdAt: true, updatedAt: true, sentAt: true, lastViewedAt: true, acceptedAt: true, declinedAt: true, destinations: true } },
      },
    }),
    db.leadNote.findMany({ where: { leadId: id }, orderBy: { createdAt: 'desc' }, take: 100 }),
    db.user.findMany({ where: { agencyId: actor.agencyId }, select: { id: true, name: true, email: true }, orderBy: { createdAt: 'asc' } }),
  ]);
  if (!lead) notFound();

  const userName = new Map(team.map((u) => [u.id, u.name ?? u.email] as const));
  const notes = noteRows.map((n) => ({
    id: n.id, body: n.body, kind: n.kind, authorId: n.authorId,
    authorName: n.authorId ? userName.get(n.authorId) ?? null : null,
    createdAt: n.createdAt.toISOString(),
  }));

  const sourceLabel = leadSourceLabel(lead.source);
  const destCodes = (lead.destinations ?? '').split(',').map((c) => c.trim()).filter((c) => c && c !== 'Unspecified');
  const h = await headers();
  const origin = `${h.get('x-forwarded-proto') ?? 'https'}://${h.get('x-forwarded-host') ?? h.get('host') ?? ''}`;

  // Replaced versions repeat the same trip, so they are not added again.
  const live = lead.proposals.filter((p) => p.status !== 'SUPERSEDED');
  const totalQuoted = live.reduce((s, p) => s + Number(p.pricePaise), 0);
  const latestProposal = live[0];
  const canAssign = can(actor.role, 'lead.viewAll');
  const followUpDue = !!lead.followUpAt && lead.followUpAt <= followUpDueCutoff(todayIST()) && lead.status !== 'BOOKED' && lead.status !== 'LOST';

  // A simple activity timeline from lead + proposal events
  const events: Array<{ at: Date; title: string; sub?: string }> = [];
  events.push({ at: lead.createdAt, title: sourceLabel ? `Lead created · ${sourceLabel}` : 'Lead created' });
  for (const p of lead.proposals) {
    events.push({ at: p.createdAt, title: `Proposal ${p.code} created`, sub: `${p.name} · ${fmt(p.pricePaise)}` });
    if (p.sentAt) events.push({ at: p.sentAt, title: `Proposal ${p.code} sent` });
    if (p.lastViewedAt) events.push({ at: p.lastViewedAt, title: `Customer viewed ${p.code}` });
    if (p.acceptedAt)   events.push({ at: p.acceptedAt,   title: `Customer accepted ${p.code}` });
    if (p.status === 'DECLINED') events.push({ at: p.declinedAt ?? p.updatedAt, title: `Customer declined ${p.code}` });
    if (p.status === 'BOOKED')   events.push({ at: p.updatedAt, title: `Booked from ${p.code}` });
  }
  events.sort((a, b) => b.at.getTime() - a.at.getTime());

  const reach = (phone: string) => `https://wa.me/${waNumber(phone)}`;
  const assigneeName = lead.assignee ? (lead.assignee.id === actor.userId ? 'You' : (lead.assignee.name ?? lead.assignee.email)) : null;

  return (
    <div className="shell py-8 lg:py-10 space-y-6 overflow-x-clip">
      <Link href="/leads" className="inline-flex items-center gap-1.5 text-sm text-[rgb(var(--text-secondary))] hover:text-ink"><ArrowLeft className="w-4 h-4" aria-hidden />Back to leads</Link>

      <PageHeader
        title={lead.customerName}
        description={[lead.customerEmail, lead.customerPhone, `Created ${formatDateIST(lead.createdAt)}${sourceLabel ? ` from the ${sourceLabel}` : ''}`].filter(Boolean).join(' · ')}
        actions={
          <>
            <ActionForm action={setLeadStatusAction.bind(null, lead.id)} success="Lead stage updated" className="inline-flex items-center gap-2">
              <select name="status" aria-label="Lead stage" defaultValue={lead.status} className="control h-9 w-auto min-w-[140px] text-sm px-3">
                {LEAD_STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
              </select>
              <Button size="sm" variant="secondary" type="submit">Update</Button>
            </ActionForm>
            <LeadActions
              lead={{ id: lead.id, ...leadFormValues(lead) }}
              showView={false}
              quoteCount={lead.proposals.length}
              deleteLocked={lead.proposals.some((p) => p.status === 'ACCEPTED' || p.status === 'BOOKED')}
              canDelete={actor.role === 'AGENCY_OWNER'}
              redirectAfterDelete
            />
            <ButtonLink href={tripFromLead(lead) as any} size="sm" className="gap-1.5"><Sparkles className="w-4 h-4" aria-hidden />New trip</ButtonLink>
          </>
        }
      />

      <div className="grid lg:grid-cols-[1fr_360px] gap-6 items-start">
        <div className="space-y-6 min-w-0">
          {/* KPI strip */}
          <div className="grid gap-3 grid-cols-1 sm:grid-cols-3">
            <Card><CardContent className="pt-5">
              <p className="label">Proposals</p>
              <p className="mt-1 text-3xl font-bold text-ink">{live.length}</p>
            </CardContent></Card>
            <Card><CardContent className="pt-5">
              <p className="label">Total quoted</p>
              <p className="mt-1 text-2xl sm:text-xl lg:text-2xl font-bold text-ink money break-words min-w-0">{fmt(BigInt(totalQuoted))}</p>
            </CardContent></Card>
            <Card><CardContent className="pt-5">
              <p className="label">Stage</p>
              <p className="mt-1.5"><Pill variant={LEAD_STATUS_VARIANT[lead.status] ?? 'neutral'}>{statusLabel(lead.status)}</Pill></p>
            </CardContent></Card>
          </div>

          {/* Trip request summary */}
          <Card>
            <CardContent className="pt-6 space-y-2">
              <h2 className="text-lg font-semibold text-ink">Trip request</h2>
              <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
                <div><dt className="label">Destinations</dt><dd className="mt-1">{destCodes.length ? <RouteCode codes={destCodes} /> : '—'}</dd></div>
                <div><dt className="label">From</dt><dd className="mt-0.5">{lead.originCity ?? '—'}</dd></div>
                <div><dt className="label">Travel date</dt><dd className="mt-0.5 font-mono">{lead.travelDate ? formatTripDate(lead.travelDate) : '—'}</dd></div>
                <div><dt className="label">Nights</dt><dd className="mt-0.5 font-mono">{lead.nights ?? '—'}</dd></div>
                <div><dt className="label">Travellers</dt><dd className="mt-0.5">{lead.adults != null || lead.children != null ? `${lead.adults ?? 0} adult${lead.adults === 1 ? '' : 's'}${lead.children ? `, ${lead.children} child${lead.children === 1 ? '' : 'ren'}` : ''}` : '—'}</dd></div>
                <div><dt className="label">Budget</dt><dd className="mt-0.5 money">{lead.budgetPaise != null ? formatInr(lead.budgetPaise) : '—'}</dd></div>
              </dl>
            </CardContent>
          </Card>

          {/* Notes & activity */}
          <LeadNotesPanel leadId={lead.id} notes={notes} currentUserId={actor.userId} isOwner={actor.role === 'AGENCY_OWNER'} />

          {/* Proposals */}
          <section>
            <h2 className="text-[18px] font-extrabold text-ink tracking-[-0.01em] mb-3">Proposals ({live.length}){lead.proposals.length > live.length && <span className="ml-2 text-sm font-semibold text-[rgb(var(--text-tertiary))]">+ {lead.proposals.length - live.length} replaced version{lead.proposals.length - live.length !== 1 ? 's' : ''}</span>}</h2>
            <Card><CardContent className="pt-2">
              {lead.proposals.length === 0 ? (
                <EmptyState dense icon={<FileText className="w-7 h-7" />} title="No proposals yet" body="Build a trip from here and save it: it is added to this lead." primary={{ label: 'Build a proposal', href: tripFromLead(lead) }} />
              ) : (
                <>
                {/* Phones: stacked rows. */}
                <ul className="md:hidden divide-y divide-border-subtle">
                  {lead.proposals.map((p) => {
                    const codes = proposalCodes(p.destinations);
                    return (
                      <li key={p.id} className="py-3.5 space-y-1.5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <Link href={`/itinerary/${p.id}/customize` as any} className="inline-flex items-center min-h-6 hit-area font-mono text-[12.5px] font-bold text-crimson-700 hover:underline whitespace-nowrap">{p.code}</Link>
                            <div className="text-[13.5px] text-ink break-words">{p.name}</div>
                          </div>
                          <Pill variant={proposalStatusVariant[p.status] ?? 'neutral'}>{statusLabel(p.status)}</Pill>
                        </div>
                        {codes.length > 0 && <RouteCode codes={codes} />}
                        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[12.5px]">
                          <span className="text-[rgb(var(--text-secondary))]">Created <span className="font-mono">{formatDateIST(p.createdAt)}</span></span>
                          <span className="money text-[14px] text-ink">{fmt(p.pricePaise)}</span>
                        </div>
                        <div className="flex flex-wrap gap-x-4">
                          <a href={`/p/${p.shareToken}`} target="_blank" rel="noreferrer" className="text-xs font-semibold text-crimson-700 hover:underline inline-flex items-center gap-1 min-h-6 hit-area">Open customer link <ExternalLink className="w-3 h-3" aria-hidden /></a>
                          {p.status === 'BOOKED' && <BookingLinks proposalId={p.id} />}
                        </div>
                      </li>
                    );
                  })}
                </ul>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-sm tnum">
                    <thead><tr className="text-left label border-b border-border"><th className="py-3 pr-4">Code</th><th className="py-3 pr-4">Trip</th><th className="py-3 pr-4">Created</th><th className="py-3 pr-4 text-right">Price</th><th className="py-3 pr-4">Status</th><th className="py-3"><span className="sr-only">Actions</span></th></tr></thead>
                    <tbody>
                      {lead.proposals.map((p) => {
                        const codes = proposalCodes(p.destinations);
                        return (
                          <tr key={p.id} className="border-b border-border-subtle hover:bg-surface-2 transition-colors">
                            <td className="py-3 pr-4 font-mono text-xs whitespace-nowrap"><Link href={`/itinerary/${p.id}/customize` as any} className="text-crimson-700 hover:underline">{p.code}</Link></td>
                            <td className="py-3 pr-4">{codes.length > 0 ? <RouteCode codes={codes} /> : p.name}</td>
                            <td className="py-3 pr-4 text-[rgb(var(--text-secondary))] font-mono text-xs whitespace-nowrap">{formatDateIST(p.createdAt)}</td>
                            <td className="py-3 pr-4 money text-right whitespace-nowrap">{fmt(p.pricePaise)}</td>
                            <td className="py-3 pr-4"><Pill variant={proposalStatusVariant[p.status] ?? 'neutral'}>{statusLabel(p.status)}</Pill></td>
                            <td className="py-3 text-right whitespace-nowrap space-x-3">
                              {p.status === 'BOOKED' && <BookingLinks proposalId={p.id} />}
                              <a href={`/p/${p.shareToken}`} target="_blank" rel="noreferrer" className="text-xs text-crimson-700 hover:underline inline-flex items-center gap-1 min-h-6 hit-area">Open <ExternalLink className="w-3 h-3" aria-hidden /></a>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                </>
              )}
            </CardContent></Card>
          </section>
        </div>

        {/* Right rail: follow-up, owner, contact + timeline */}
        <aside className="space-y-4 min-w-0">
          <Card>
            <CardContent className="pt-6 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-ink flex items-center gap-2">Follow up {followUpDue && <Pill variant="live">Due</Pill>}</h3>
                <p className="mt-1 text-xs text-[rgb(var(--text-secondary))]">{lead.followUpAt ? `Due ${formatTripDate(lead.followUpAt)}. It shows on the dashboard and in the morning email.` : 'Pick a date to be reminded on the dashboard and in the morning email.'}</p>
                <ActionForm action={setLeadFollowUpAction.bind(null, lead.id)} success="Follow-up saved" className="mt-2 flex items-center gap-2">
                  <input type="date" name="followUpAt" aria-label="Follow-up date" defaultValue={lead.followUpAt ? lead.followUpAt.toISOString().slice(0, 10) : ''} min={todayIST()} required className="control h-9 flex-1 min-w-0 text-sm" />
                  <Button size="sm" variant="secondary" type="submit">Save</Button>
                </ActionForm>
                {lead.followUpAt && (
                  <ActionForm action={setLeadFollowUpAction.bind(null, lead.id)} success="Follow-up cleared" className="mt-1">
                    <input type="hidden" name="followUpAt" value="" />
                    <button type="submit" className="text-xs font-semibold text-navy-700 hover:underline min-h-6 hit-area">Clear follow-up</button>
                  </ActionForm>
                )}
              </div>
              <div className="border-t border-border-subtle pt-4">
                <h3 className="text-sm font-semibold text-ink">Looked after by</h3>
                {canAssign ? (
                  <ActionForm action={assignLeadAction.bind(null, lead.id)} success="Lead reassigned" className="mt-2 flex items-center gap-2">
                    <select name="assigneeId" aria-label="Looked after by" defaultValue={lead.assigneeId ?? ''} className="control h-9 flex-1 min-w-0 text-sm">
                      <option value="">Nobody yet</option>
                      {team.map((u) => <option key={u.id} value={u.id}>{u.id === actor.userId ? `${u.name ?? u.email} (you)` : (u.name ?? u.email)}</option>)}
                    </select>
                    <Button size="sm" variant="secondary" type="submit">Assign</Button>
                  </ActionForm>
                ) : (
                  <p className="mt-1 text-sm text-ink">{assigneeName ?? 'Nobody yet'}</p>
                )}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-6 space-y-3">
              <h3 className="text-sm font-semibold text-ink">Reach the customer</h3>
              <div className="space-y-2 text-sm">
                {lead.customerEmail && (
                  <a href={`mailto:${lead.customerEmail}`} className="flex items-center gap-2 px-3 py-2 rounded-md hover:bg-navy-50 transition-colors">
                    <Mail className="w-4 h-4 text-crimson-700" aria-hidden /><span className="flex-1 truncate">{lead.customerEmail}</span>
                  </a>
                )}
                {lead.customerPhone && (
                  <>
                    <a href={`tel:${lead.customerPhone}`} className="flex items-center gap-2 px-3 py-2 rounded-md hover:bg-navy-50 transition-colors">
                      <Phone className="w-4 h-4 text-crimson-700" aria-hidden /><span className="flex-1">{lead.customerPhone}</span>
                    </a>
                    <a href={reach(lead.customerPhone)} target="_blank" rel="noreferrer" className="flex items-center gap-2 px-3 py-2 rounded-md hover:bg-navy-50 transition-colors">
                      <MessageCircle className="w-4 h-4 text-[#25D366]" aria-hidden /><span className="flex-1">WhatsApp</span>
                    </a>
                    {latestProposal && (
                      <SendProposalLink proposalId={latestProposal.id} href={`${reach(lead.customerPhone)}?text=${encodeURIComponent(`Hi ${lead.customerName.split(' ')[0]}, here's the proposal I prepared for you (${latestProposal.code}): ${origin}/p/${latestProposal.shareToken}`)}`} className={`${buttonVariants({ variant: 'secondary', size: 'sm' })} w-full gap-1.5 mt-1`}><MessageCircle className="w-4 h-4 text-[#107C41]" aria-hidden />Send latest proposal on WhatsApp</SendProposalLink>
                    )}
                  </>
                )}
                {!lead.customerEmail && !lead.customerPhone && (
                  <p className="text-xs text-[rgb(var(--text-secondary))]">No contact details yet. Use the pencil button above to add a phone number or email.</p>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Activity timeline */}
          <Card>
            <CardContent className="pt-6">
              <h3 className="text-sm font-semibold text-ink mb-3">Activity</h3>
              <ol className="relative border-l-2 border-crimson-500/20 pl-4 space-y-3">
                {events.map((e, i) => (
                  <li key={i} className="relative">
                    <span aria-hidden className="absolute -left-[19px] top-1 w-3 h-3 rounded-full bg-crimson-700 border-2 border-canvas" />
                    <p className="text-xs text-ink font-medium">{e.title}</p>
                    {e.sub && <p className="text-[11px] text-[rgb(var(--text-secondary))]">{e.sub}</p>}
                    <p className="text-[11px] font-mono text-[rgb(var(--text-tertiary))] mt-0.5 tnum">{formatDateTimeIST(e.at)}</p>
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  );
}

/** A booked quote: its voucher (staff only) and the bookings list. */
function BookingLinks({ proposalId }: { proposalId: string }) {
  return (
    <span className="inline-flex gap-3">
      <a href={`/api/booking-voucher/${proposalId}`} target="_blank" rel="noreferrer" className="text-xs font-semibold text-crimson-700 hover:underline inline-flex items-center gap-1 min-h-6 hit-area">Voucher <FileText className="w-3 h-3" aria-hidden /></a>
      <Link href="/bookings" className="text-xs font-semibold text-crimson-700 hover:underline inline-flex items-center min-h-6 hit-area">View booking</Link>
    </span>
  );
}

/** Proposal.destinations is stored JSON (an array of { cityCode, … }). */
function proposalCodes(json: string | null | undefined): string[] {
  try {
    const arr = JSON.parse(json ?? '[]') as Array<{ cityCode?: string }>;
    return Array.isArray(arr) ? arr.map((d) => d.cityCode).filter((c): c is string => !!c) : [];
  } catch {
    return [];
  }
}

/** The trip builder, prefilled from the lead and saving against it. */
function tripFromLead(lead: { id: string; destinations: string; nights: number | null; travelDate: Date | null; adults?: number | null }): string {
  const q = new URLSearchParams({ lead: lead.id });
  if (lead.destinations && lead.destinations !== 'Unspecified') q.set('dest', lead.destinations);
  if (lead.nights) q.set('nights', String(lead.nights));
  if (lead.travelDate && lead.travelDate.toISOString().slice(0, 10) >= todayIST()) q.set('date', lead.travelDate.toISOString().slice(0, 10));
  if (lead.adults) q.set('adults', String(lead.adults));
  return `/itinerary/new?${q}`;
}
