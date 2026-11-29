'use server';
// "Email it to the customer" from the save dialog: the proposal link in the agency's name, reply-to the agency.
import { db } from '@/lib/db/client';
import { checkPermission, proposalScope } from '@/lib/auth/permissions';
import { hit } from '@/lib/rate-limit';
import { sendNotification } from '@/lib/email/notify';
import { emailIsLive } from '@/lib/email/resend';
import { appUrl } from '@/lib/flags';
import { formatMoney } from '@/lib/money';
import { getDisplayRate } from '@/lib/fx-display';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function sendProposalEmailAction(proposalId: string, to: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const perm = await checkPermission('trip.build');
  if (!perm.ok) return { ok: false, error: perm.error };
  const actor = perm.actor;
  const email = String(to ?? '').trim();
  if (!EMAIL_RE.test(email) || email.length > 200) return { ok: false, error: 'Enter a valid email address for the customer.' };
  if (!emailIsLive()) return { ok: false, error: 'Email isn’t set up yet. Share the link by WhatsApp or copy it instead.' };
  // The platform's sending domain must not become a way to mail anyone at volume.
  if (!(await hit(`proposal-email:user:${actor.userId}`, 30, 3600)).ok) return { ok: false, error: 'Too many emails sent in the last hour. Try again later, or copy the link.' };

  const p = await db.proposal.findFirst({
    where: { id: String(proposalId), agencyId: actor.agencyId, ...proposalScope(actor) },
    select: {
      id: true, code: true, name: true, status: true, pricePaise: true, currency: true, fxRate: true, shareToken: true,
      validUntil: true, createdAt: true, sentAt: true, leadId: true,
      lead: { select: { customerName: true } },
      agency: { select: { id: true, name: true, logoUrl: true, primaryColor: true, supportEmail: true, email: true, supportPhone: true, quoteValidityDays: true } },
    },
  });
  if (!p) return { ok: false, error: 'Proposal not found.' };
  if (p.status === 'SUPERSEDED' || p.status === 'DECLINED') return { ok: false, error: 'This proposal is closed, so it can’t be sent.' };

  const validUntil = p.validUntil ?? new Date(p.createdAt.getTime() + (p.agency.quoteValidityDays || 7) * 86_400_000);
  const name = p.lead?.customerName && p.lead.customerName !== 'Unknown customer' ? p.lead.customerName : 'traveller';
  const r = await sendNotification({
    template: 'proposal_to_customer',
    to: email,
    agency: p.agency,
    data: {
      customerName: name, agencyName: p.agency.name, tripName: p.name,
      // The quote's locked rate; older quotes saved before the lock use today's rate.
      totalText: formatMoney(p.pricePaise, p.currency || 'INR', p.fxRate ?? (p.currency && p.currency !== 'INR' ? await getDisplayRate(p.currency) : 1)),
      validUntil, href: `${appUrl()}/p/${p.shareToken}`,
    },
  });
  if (r.status !== 'SENT') return { ok: false, error: 'The email couldn’t be sent just now. Share the link by WhatsApp or copy it instead.' };

  await db.proposal.update({ where: { id: p.id }, data: { sentAt: p.sentAt ?? new Date(), ...(p.status === 'DRAFT' ? { status: 'SENT' } : {}) } });
  if (p.leadId) await db.leadNote.create({ data: { leadId: p.leadId, authorId: actor.userId, kind: 'SYSTEM', body: `Emailed ${p.code} to ${email}` } });
  return { ok: true };
}
