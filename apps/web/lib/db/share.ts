// Public proposal access by shareToken (no agency check: the token IS the auth).
// Everything a customer can do on /p/<token> goes through here, and every write re-checks
// the proposal's state on the server (open, not replaced, not expired, agency active).

import { cache } from 'react';
import { db } from './client';
import { proposalToItinerary, proposalValidUntil } from './proposals';
import { emitNotification, later } from './notifications';
import { notifyStaff } from '@/lib/email/notify';
import { getDisplayRate } from '@/lib/fx-display';
import { formatMoney } from '@/lib/money';
import { todayIST } from '@/lib/format';
import { can } from '@/lib/auth/permissions';
import type { Role } from '@/lib/auth/ctx';

// Only what the customer page renders. Never the lead's notes, the net cost or the markup.
const PUBLIC_AGENCY = {
  id: true, name: true, status: true, contact: true, email: true, primaryColor: true, accentColor: true, logoUrl: true, tagline: true,
  footerText: true, supportEmail: true, supportPhone: true, website: true, currency: true, quoteValidityDays: true,
  termsText: true, cancellationText: true, paymentTermsText: true, visaFeePaise: true,
} as const;

// React cache: generateMetadata and the page both ask for the same proposal: one DB round trip per request.
export const getProposalByToken = cache(async function getProposalByToken(token: string) {
  return db.proposal.findUnique({
    where: { shareToken: token },
    select: {
      id: true, code: true, name: true, status: true, agencyId: true, travelDate: true, nationality: true, travelers: true,
      destinations: true, days: true, flights: true, visa: true, insurance: true, pricePaise: true, pricePerAdultPaise: true,
      gstPaise: true, tcsPaise: true, taxJson: true, currency: true, fxRate: true, createdAt: true, validUntil: true,
      supersededById: true, acceptedAt: true, declinedAt: true, version: true,
      lead: { select: { customerName: true } },
      agency: { select: PUBLIC_AGENCY },
    },
  });
});

export type PublicProposal = NonNullable<Awaited<ReturnType<typeof getProposalByToken>>>;

/** The page's itinerary view of a public proposal (same shape as the builder's). */
export function publicItinerary(p: PublicProposal) {
  return proposalToItinerary({ ...p, netCostPaise: 0n, markupPaise: 0n } as any)!;
}

/** The newest version's share token when this proposal was revised (follows the whole chain). */
export async function latestVersionToken(p: { id: string; supersededById: string | null }): Promise<string | null> {
  let nextId = p.supersededById;
  let token: string | null = null;
  for (let hops = 0; nextId && hops < 20; hops++) {
    const n = await db.proposal.findUnique({ where: { id: nextId }, select: { shareToken: true, supersededById: true } });
    if (!n) break;
    token = n.shareToken;
    nextId = n.supersededById;
  }
  return token;
}

/**
 * Money in the quote's locked currency and rate. Rows saved before quotes kept their rate (fxRate null)
 * keep showing the agency's display currency at today's rate, as they always did.
 */
export async function proposalMoney(p: { currency: string; fxRate: number | null; agency?: { currency: string } | null }) {
  const locked = p.fxRate != null;
  const currency = ((locked ? p.currency : p.agency?.currency ?? p.currency) || 'INR').toUpperCase();
  const rate = currency === 'INR' ? 1 : locked ? p.fxRate! : await getDisplayRate(currency);
  return { currency, rate, fmt: (paise: number | bigint) => formatMoney(paise, currency, rate) };
}

export type ResponseRefusal = 'not_found' | 'closed' | 'expired' | 'unavailable';

/** Whether a customer may still respond to this proposal right now. */
export function responseState(p: { status: string; validUntil: Date | null; createdAt: Date; travelDate: Date; agency: { status: string; quoteValidityDays: number } }, now = new Date()):
  'open' | 'accepted' | 'declined' | 'superseded' | 'expired' | 'unavailable' {
  if (p.agency.status === 'SUSPENDED') return 'unavailable';
  if (p.status === 'ACCEPTED' || p.status === 'BOOKED') return 'accepted';
  if (p.status === 'DECLINED') return 'declined';
  if (p.status === 'SUPERSEDED') return 'superseded';
  // Travel dates are calendar dates (stored as UTC midnight); "today" is India's date.
  if (now > proposalValidUntil(p, p.agency.quoteValidityDays) || p.travelDate.toISOString().slice(0, 10) < todayIST()) return 'expired';
  return 'open';
}

async function loadForResponse(token: string) {
  return db.proposal.findUnique({
    where: { shareToken: token },
    select: {
      id: true, code: true, name: true, agencyId: true, ownerUserId: true, leadId: true, status: true, pricePaise: true,
      validUntil: true, createdAt: true, travelDate: true, destinations: true,
      lead: { select: { customerName: true, status: true, assigneeId: true } },
      agency: { select: { status: true, quoteValidityDays: true } },
    },
  });
}

/**
 * The proposal's lead, created now for a proposal that never had one (a ready-made package sent before
 * its first save), so a customer's full message is always kept on a lead the agent can open.
 */
async function ensureLead(p: { id: string; agencyId: string; ownerUserId: string | null; leadId: string | null; travelDate: Date; destinations: string }): Promise<string> {
  if (p.leadId) return p.leadId;
  let dests: Array<{ cityCode?: string; nights?: number }> = [];
  try { dests = JSON.parse(p.destinations); } catch { /* unreadable: lead without destinations */ }
  const lead = await db.lead.create({
    data: {
      agencyId: p.agencyId, customerName: 'Unknown customer', createdById: p.ownerUserId, source: 'template', status: 'QUOTED',
      destinations: dests.map((d) => d.cityCode).filter(Boolean).join(','), travelDate: p.travelDate,
      nights: dests.reduce((s, d) => s + (Number(d.nights) || 0), 0),
    },
  });
  // Only attach when still lead-less: a save at the same moment may have created one.
  const r = await db.proposal.updateMany({ where: { id: p.id, leadId: null }, data: { leadId: lead.id } });
  if (r.count === 1) return lead.id;
  await db.lead.delete({ where: { id: lead.id } }).catch(() => {});
  return (await db.proposal.findUnique({ where: { id: p.id }, select: { leadId: true } }))!.leadId!;
}

/** Who hears about a customer's response: the proposal owner, else the lead's assignee, else the owners (userId null). */
const staffFor = (p: { ownerUserId: string | null; lead: { assigneeId: string | null } | null }) => p.ownerUserId ?? p.lead?.assigneeId ?? null;

/** Moves the lead along with the customer, never backwards from booked/accepted. */
async function moveLead(leadId: string | null, to: 'ACCEPTED' | 'FOLLOWUP', from: string | undefined) {
  if (!leadId) return;
  const order = ['NEW', 'QUOTED', 'FOLLOWUP', 'ACCEPTED', 'BOOKED'];
  if (order.indexOf(from ?? 'NEW') > order.indexOf(to)) return;
  await db.lead.update({ where: { id: leadId }, data: { status: to } }).catch(() => {});
}

/**
 * A real customer opened the link (the caller skips agency staff and link-preview robots).
 * The first view sets firstViewedAt, moves DRAFT/SENT to VIEWED and notifies once (bell + email).
 */
export async function recordProposalView(token: string) {
  try {
    const p = await db.proposal.findUnique({
      where: { shareToken: token },
      select: { id: true, code: true, name: true, agencyId: true, status: true, ownerUserId: true, firstViewedAt: true, lastViewedAt: true, lead: { select: { customerName: true, assigneeId: true } } },
    });
    if (!p) return;
    const now = new Date();
    const status = p.status === 'DRAFT' || p.status === 'SENT' ? 'VIEWED' : p.status;
    await db.proposal.update({ where: { id: p.id }, data: { lastViewedAt: now, status } });
    if (p.firstViewedAt) return;
    // Claim the first view atomically, so two tabs opening together notify once. A row viewed before
    // firstViewedAt existed (lastViewedAt set) gets that date and no second "first view" alert.
    const first = await db.proposal.updateMany({ where: { id: p.id, firstViewedAt: null }, data: { firstViewedAt: p.lastViewedAt ?? now } });
    if (first.count === 0 || p.lastViewedAt) return;
    const customerName = p.lead?.customerName && p.lead.customerName !== 'Unknown customer' ? p.lead.customerName : 'Your customer';
    await emitNotification({
      agencyId: p.agencyId, userId: staffFor(p),
      kind: 'PROPOSAL_VIEWED',
      title: `${p.code} opened by ${customerName === 'Your customer' ? 'the customer' : customerName}`,
      body: 'They opened the proposal for the first time. A good moment to follow up.',
      href: `/proposals?q=${encodeURIComponent(p.code)}`,
    });
    await notifyStaff({ agencyId: p.agencyId, userId: staffFor(p), template: 'proposal_viewed', data: { code: p.code, customerName, tripName: p.name, href: `/proposals?q=${encodeURIComponent(p.code)}` } });
  } catch (e) {
    console.error('[recordProposalView]', e);   // viewing must never break the page
  }
}

/** Customer accepted. Refused unless the proposal is open (not replaced, declined, expired) and the agency active. */
export async function recordProposalAcceptance(token: string): Promise<true | ResponseRefusal> {
  const p = await loadForResponse(token);
  if (!p) return 'not_found';
  const state = responseState(p);
  if (state === 'accepted') return true;   // already accepted or booked: nothing to change, don't notify twice
  if (state !== 'open') return state === 'expired' || state === 'unavailable' ? state : 'closed';
  const r = await db.proposal.updateMany({ where: { id: p.id, status: { in: ['DRAFT', 'SENT', 'VIEWED'] } }, data: { status: 'ACCEPTED', acceptedAt: new Date() } });
  if (r.count === 0) return 'closed';
  await moveLead(p.leadId, 'ACCEPTED', p.lead?.status);
  const customerName = p.lead?.customerName && p.lead.customerName !== 'Unknown customer' ? p.lead.customerName : 'The customer';
  const href = `/proposals?q=${encodeURIComponent(p.code)}`;
  const data = { code: p.code, customerName, tripName: p.name, totalPaise: p.pricePaise, href };
  const who = staffFor(p);
  const role = who ? (await db.user.findUnique({ where: { id: who }, select: { role: true } }))?.role : null;
  // A counsellor can't book: tell them who can, and tell the owners and ops too, so someone books it.
  const whoBooks = !who || can(role as Role | null, 'booking.create');
  await emitNotification({
    agencyId: p.agencyId, userId: who, kind: 'PROPOSAL_ACCEPTED', title: `${p.code} accepted`, href,
    body: `${customerName} accepted the proposal. ${whoBooks ? 'You can book it from the Proposals page.' : 'Ask your agency owner or ops to book it.'}`,
  });
  later(() => notifyStaff({ agencyId: p.agencyId, userId: who, template: 'proposal_accepted', data: { ...data, canBook: whoBooks } }));
  if (!whoBooks) {
    await emitNotification({ agencyId: p.agencyId, userId: null, kind: 'PROPOSAL_ACCEPTED', title: `${p.code} accepted`, href, body: `${customerName} accepted the proposal. You can book it from the Proposals page.` });
    later(() => notifyStaff({ agencyId: p.agencyId, template: 'proposal_accepted', data }));
  }
  return true;
}

/**
 * Customer asked for changes. The proposal's status stays as it is: the message goes on the lead
 * and to the agent, who sends a revised version. Allowed on an open or expired quote (asking for
 * a fresh price is exactly what an expired quote needs).
 */
export async function recordProposalChangeRequest(token: string, message: string): Promise<true | ResponseRefusal> {
  const p = await loadForResponse(token);
  if (!p) return 'not_found';
  const state = responseState(p);
  if (state === 'unavailable') return state;
  if (state !== 'open' && state !== 'expired') return 'closed';
  await db.proposal.update({ where: { id: p.id }, data: { changesRequestedAt: new Date() } });
  const leadId = await ensureLead(p);
  await db.leadNote.create({ data: { leadId, authorId: null, kind: 'NOTE', body: `Customer asked for changes on ${p.code}:\n${message}` } });
  await moveLead(leadId, 'FOLLOWUP', p.lead?.status);
  const customerName = p.lead?.customerName && p.lead.customerName !== 'Unknown customer' ? p.lead.customerName : 'The customer';
  const preview = message.length > 400 ? `${message.slice(0, 400)}…` : message;
  const href = `/leads/${leadId}`;
  await emitNotification({ agencyId: p.agencyId, userId: staffFor(p), kind: 'PROPOSAL_CHANGES_REQUESTED', title: `${p.code}: ${customerName} asked for changes`, body: `"${preview}"`, href });
  later(() => notifyStaff({ agencyId: p.agencyId, userId: staffFor(p), template: 'proposal_changes_requested', data: { code: p.code, customerName, message, href } }));
  return true;
}

/** Customer declined, with an optional reason. Only an open (or expired) quote can be declined. */
export async function recordProposalDecline(token: string, reason?: string): Promise<true | ResponseRefusal> {
  const p = await loadForResponse(token);
  if (!p) return 'not_found';
  const state = responseState(p);
  if (state === 'declined') return true;
  if (state === 'unavailable') return state;
  if (state !== 'open' && state !== 'expired') return 'closed';
  const why = reason?.trim() || null;
  const r = await db.proposal.updateMany({ where: { id: p.id, status: { in: ['DRAFT', 'SENT', 'VIEWED'] } }, data: { status: 'DECLINED', declinedAt: new Date(), declineReason: why } });
  if (r.count === 0) return 'closed';
  const leadId = await ensureLead(p);
  await db.leadNote.create({ data: { leadId, authorId: null, kind: 'NOTE', body: `Customer declined ${p.code}${why ? `:\n${why}` : '.'}` } });
  const customerName = p.lead?.customerName && p.lead.customerName !== 'Unknown customer' ? p.lead.customerName : 'The customer';
  const href = `/leads/${leadId}`;
  await emitNotification({ agencyId: p.agencyId, userId: staffFor(p), kind: 'PROPOSAL_DECLINED', title: `${p.code} declined`, body: why ? `${customerName}: "${why.slice(0, 300)}"` : `${customerName} declined the proposal.`, href });
  later(() => notifyStaff({ agencyId: p.agencyId, userId: staffFor(p), template: 'proposal_declined', data: { code: p.code, customerName, reason: why ?? undefined, href } }));
  return true;
}

export { proposalToItinerary };
