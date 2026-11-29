'use server';
import { saveProposal, updateProposal, markProposalSent, proposalValidUntil } from '@/lib/db/proposals';
import { proposalMoney } from '@/lib/db/share';
import { db } from '@/lib/db/client';
import { checkPermission, proposalScope } from '@/lib/auth/permissions';
import { sendNotification } from '@/lib/email/notify';
import { emailIsLive } from '@/lib/email/resend';
import { renderProposalPdf } from '@/lib/pdf/documents';
import { hit } from '@/lib/rate-limit';
import { appUrl } from '@/lib/flags';
import type { Itinerary } from '@/lib/itinerary/types';
import { revalidatePath } from 'next/cache';
import { errSummary } from '@/lib/observability';
import { unstable_rethrow } from 'next/navigation';

export async function saveProposalAction(args: {
  itinerary: Itinerary;
  customer?: { name?: string; email?: string; phone?: string };
  markupPct?: number;
  /** Set when the builder is editing a saved proposal: it is updated, not duplicated. */
  proposalId?: string;
}): Promise<{ ok: true; id: string; code: string; shareToken: string; status: string } | { ok: false; error: string }> {
  try {
    const r = await (args.proposalId ? updateProposal : saveProposal)({
      proposalId: args.proposalId!,
      itinerary: args.itinerary,
      customerName: args.customer?.name,
      customerEmail: args.customer?.email,
      customerPhone: args.customer?.phone,
      markupPct: args.markupPct,
    });
    revalidatePath('/proposals');
    revalidatePath('/leads');
    revalidatePath('/dashboard');
    return { ok: true, id: r.id, code: r.code, shareToken: r.shareToken, status: r.status };
  } catch (e: any) {
    unstable_rethrow(e);   // a sign-in redirect must reach the browser, not be shown as an error
    console.error('[saveProposalAction]', errSummary(e));
    // Our own messages (plain Error, ItineraryPriceError, PermissionError) are written for agents;
    // database and other internal errors are not (and can name the server).
    const own = e instanceof Error && ['Error', 'ItineraryPriceError', 'PermissionError'].includes(e.name);
    return { ok: false, error: own && e.message ? e.message : 'We couldn’t save this proposal. Please try again.' };
  }
}

/** The agent shared the customer link (copy, WhatsApp, email): a draft becomes Sent. */
export async function markProposalSentAction(proposalId: string): Promise<{ ok: boolean }> {
  try {
    const ok = await markProposalSent(proposalId);
    if (ok) { revalidatePath('/proposals'); revalidatePath('/dashboard'); }
    return { ok };
  } catch (e) {
    console.error('[markProposalSentAction]', e);
    return { ok: false };
  }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** "Email to customer" (proposals list and the builder's save dialog): sends the proposal link, with the
 *  PDF attached when it renders in time, from the agency (reply-to the agency), marks it Sent and notes it
 *  on the lead. `to` defaults to the lead's email. */
export async function emailProposalToCustomerAction(proposalId: string, toArg?: string): Promise<{ ok: true; to: string } | { ok: false; error: string }> {
  const perm = await checkPermission('trip.build');
  if (!perm.ok) return { ok: false, error: perm.error };
  const actor = perm.actor;
  if (!emailIsLive()) return { ok: false, error: 'Email sending is not set up yet. Copy the link or use WhatsApp instead.' };
  const p = await db.proposal.findFirst({ where: { id: String(proposalId), agencyId: actor.agencyId, ...proposalScope(actor) }, include: { lead: true, agency: true } });
  if (!p) return { ok: false, error: 'Proposal not found.' };
  if (p.status === 'SUPERSEDED') return { ok: false, error: 'This version was replaced. Email the latest version instead.' };
  if (p.status === 'DECLINED') return { ok: false, error: 'The customer declined this proposal. Use Copy to send them a new one.' };
  const to = (toArg ?? p.lead?.customerEmail ?? '').trim();
  if (!to) return { ok: false, error: 'Add the customer’s email on the lead first.' };
  if (!EMAIL_RE.test(to) || to.length > 200) return { ok: false, error: 'Enter a valid email address for the customer.' };
  // The platform's sending domain must not become a way to mail anyone at volume.
  if (!(await hit(`proposal-email:user:${actor.userId}`, 30, 3600)).ok || !(await hit(`email:agency:${actor.agencyId}`, 100, 3600)).ok) {
    return { ok: false, error: 'Too many emails sent in the last hour. Try again later, or copy the link.' };
  }
  const { fmt } = await proposalMoney(p);
  const customerName = p.lead?.customerName && p.lead.customerName !== 'Unknown customer' ? p.lead.customerName : 'traveller';
  const validUntil = proposalValidUntil(p, p.agency.quoteValidityDays);
  // The PDF is a bonus: if it can't be built (fonts or photos slow), the link alone still goes out.
  const pdf = await Promise.race([renderProposalPdf(p, p.agency, appUrl()), new Promise<null>((res) => setTimeout(() => res(null), 12_000))])
    .catch((e) => { console.warn('[emailProposal] PDF skipped:', errSummary(e)); return null; });
  const r = await sendNotification({
    template: 'proposal_to_customer',
    to,
    agency: p.agency,
    replyTo: p.agency.supportEmail ?? p.agency.email ?? actor.email,
    data: { customerName, agencyName: p.agency.name, tripName: p.name, totalText: fmt(p.pricePaise), validUntil: validUntil > new Date() ? validUntil : null, href: `${appUrl()}/p/${p.shareToken}` },
    ...(pdf ? { attachments: [{ filename: pdf.filename, content: pdf.buffer.toString('base64') }] } : {}),
  });
  if (r.status === 'SKIPPED') return { ok: false, error: 'Email sending is not set up yet. Copy the link or use WhatsApp instead.' };
  if (r.status === 'FAILED') return { ok: false, error: 'The email could not be sent. Check the address and try again.' };
  await markProposalSent(p.id);
  if (p.leadId) await db.leadNote.create({ data: { leadId: p.leadId, authorId: actor.userId, kind: 'SYSTEM', body: `Emailed ${p.code} to ${to}` } });
  revalidatePath('/proposals');
  if (p.leadId) revalidatePath(`/leads/${p.leadId}`);
  return { ok: true, to };
}
