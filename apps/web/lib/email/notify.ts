// Notification emails (DECISIONS.md "Notifications"). Server-only. Built on lib/email/resend.ts.
//
//   await sendNotification({ template: 'proposal_accepted', to: owner.email, agency, data: { code, customerName, tripName, href: `/proposals` } });
//   await notifyStaff({ agencyId, userId, template: 'lead_assigned', data: {...} });   // finds recipients, honours opt-out
//   await notifyPlatform('Group quote request: ...', text);                            // to PLATFORM_ALERT_EMAIL
//
// Every call: subject + plain text + simple HTML (agency name/colour/logo when `agency` is given),
// From = EMAIL_FROM with the agency name as display name, Reply-To = agency email, one EmailLog row
// (SENT | FAILED | SKIPPED). Never throws to the caller, so a failed email never breaks the action.
// With Resend off (no RESEND_API_KEY) it logs SKIPPED and returns.

import { db } from '@/lib/db/client';
import { emailIsLive, sendEmail } from './resend';
import { appUrl, platformAlertEmail } from '@/lib/flags';
import { formatInr, formatTripDate } from '@/lib/format';

export interface AgencyBrand { id?: string; name: string; logoUrl?: string | null; primaryColor?: string | null; supportEmail?: string | null; email?: string | null; supportPhone?: string | null }

interface Rendered { subject: string; heading: string; lines: string[]; cta?: { label: string; href: string } }

const money = (paise: number | bigint) => formatInr(paise);
const list = (xs: Array<string | false | null | undefined>) => xs.filter((x): x is string => !!x);

/** Each template takes its data and returns the email. `href` may be a path ("/leads/x") or a full URL. */
const TEMPLATES = {
  // ── To agency staff ──
  lead_new: (d: { customerName: string; destination?: string; travelDate?: string; travellers?: string; phone?: string; email?: string; message?: string; href: string }) => ({
    subject: `New enquiry from ${d.customerName}`,
    heading: 'New website enquiry',
    lines: list([`${d.customerName} sent an enquiry from your website.`, d.destination && `Destination: ${d.destination}`, d.travelDate && `Travel date: ${formatTripDate(d.travelDate)}`, d.travellers && `Travellers: ${d.travellers}`, d.phone && `Phone: ${d.phone}`, d.email && `Email: ${d.email}`, d.message && `Message: ${d.message}`]),
    cta: { label: 'Open the lead', href: d.href },
  }),
  proposal_viewed: (d: { code: string; customerName: string; tripName: string; href: string }) => ({
    subject: `${d.customerName} opened ${d.code}`,
    heading: 'Your proposal was opened',
    lines: [`${d.customerName} opened ${d.code} (${d.tripName}) for the first time.`],
    cta: { label: 'Open the proposal', href: d.href },
  }),
  proposal_accepted: (d: { code: string; customerName: string; tripName: string; totalPaise?: number | bigint; canBook?: boolean; href: string }) => ({
    subject: `${d.customerName} accepted ${d.code}`,
    heading: 'Proposal accepted',
    lines: list([`${d.customerName} accepted ${d.code} (${d.tripName}).`, d.totalPaise != null && `Quoted total: ${money(d.totalPaise)}`, d.canBook === false ? 'Ask your agency owner or ops to book it.' : 'You can book it from the Proposals page.']),
    cta: { label: 'Open the proposal', href: d.href },
  }),
  proposal_changes_requested: (d: { code: string; customerName: string; message: string; href: string }) => ({
    subject: `${d.customerName} asked for changes to ${d.code}`,
    heading: 'Changes requested',
    lines: [`${d.customerName} asked for changes to ${d.code}:`, d.message],
    cta: { label: 'Open the proposal', href: d.href },
  }),
  proposal_declined: (d: { code: string; customerName: string; reason?: string; href: string }) => ({
    subject: `${d.customerName} declined ${d.code}`,
    heading: 'Proposal declined',
    lines: list([`${d.customerName} declined ${d.code}.`, d.reason && `Reason: ${d.reason}`]),
    cta: { label: 'Open the proposal', href: d.href },
  }),
  booking_confirmed: (d: { code: string; tripName: string; customerName?: string; paidPaise: number | bigint; test?: boolean; href: string }) => ({
    subject: `${d.test ? 'TEST ' : ''}Booking confirmed · ${d.code}`,
    heading: d.test ? 'Test booking confirmed (not a real reservation)' : 'Booking confirmed',
    lines: list([`${d.code} · ${d.tripName}${d.customerName ? ` for ${d.customerName}` : ''} is confirmed.`, `Charged to your wallet: ${money(d.paidPaise)}`]),
    cta: { label: 'Open bookings', href: d.href },
  }),
  booking_failed: (d: { code: string; tripName: string; items: string[]; refundedPaise?: number | bigint; href: string }) => ({
    subject: `Booking problem · ${d.code}`,
    heading: 'Part of a booking could not be made',
    lines: list([`${d.code} · ${d.tripName}`, `Not booked: ${d.items.join(', ')}`, d.refundedPaise != null && Number(d.refundedPaise) > 0 && `${money(d.refundedPaise)} has been returned to your wallet.`]),
    cta: { label: 'Open bookings', href: d.href },
  }),
  booking_cancelled: (d: { code: string; tripName: string; item?: string; refundedPaise: number | bigint; href: string }) => ({
    subject: `Booking cancelled · ${d.code}`,
    heading: 'Booking cancelled',
    lines: list([`${d.item ? `${d.item} in ` : ''}${d.code} · ${d.tripName} was cancelled.`, `Refunded to your wallet: ${money(d.refundedPaise)}`]),
    cta: { label: 'Open bookings', href: d.href },
  }),
  proposal_paid: (d: { code: string; customerName: string; amountPaise: number | bigint; paidSoFarPaise: number | bigint; totalPaise: number | bigint; href: string }) => ({
    subject: `${d.customerName} paid ${money(d.amountPaise)} for ${d.code}`,
    heading: 'Customer payment received',
    lines: [`${d.customerName} paid ${money(d.amountPaise)} online for ${d.code}.`, `Paid so far: ${money(d.paidSoFarPaise)} of ${money(d.totalPaise)}.`, 'The amount has been added to the agency wallet.'],
    cta: { label: 'Open proposals', href: d.href },
  }),
  wallet_credited: (d: { amountPaise: number | bigint; reference?: string; balancePaise?: number | bigint; href: string }) => ({
    subject: `Wallet credited with ${money(d.amountPaise)}`,
    heading: 'Wallet top-up credited',
    lines: list([`${money(d.amountPaise)} was added to your wallet.`, d.reference && `Reference: ${d.reference}`, d.balancePaise != null && `New balance: ${money(d.balancePaise)}`]),
    cta: { label: 'Open statement', href: d.href },
  }),
  team_invite: (d: { agencyName: string; roleLabel: string; inviterName?: string; expiresAt?: Date; href: string }) => ({
    subject: `You're invited to join ${d.agencyName} on Global Guides`,
    heading: `Join ${d.agencyName}`,
    lines: list([`${d.inviterName ? `${d.inviterName} invited you` : 'You have been invited'} to join ${d.agencyName} as ${d.roleLabel}.`, 'Open the link to set your password and sign in.', d.expiresAt && `The link works until ${formatTripDate(d.expiresAt.toISOString())}.`]),
    cta: { label: 'Accept the invite', href: d.href },
  }),
  lead_assigned: (d: { customerName: string; assignedBy?: string; href: string }) => ({
    subject: `Lead assigned to you: ${d.customerName}`,
    heading: 'A lead was assigned to you',
    lines: [`${d.assignedBy ? `${d.assignedBy} assigned` : 'You were assigned'} the lead for ${d.customerName}.`],
    cta: { label: 'Open the lead', href: d.href },
  }),
  followup_digest: (d: { name?: string; items: Array<{ customerName: string; due: string; href: string }>; href: string }) => ({
    subject: `${d.items.length} follow-up${d.items.length === 1 ? '' : 's'} due`,
    heading: 'Follow-ups due',
    lines: [`${d.name ? `Hi ${d.name}, these` : 'These'} follow-ups are due:`, ...d.items.map((x) => `${x.customerName}, due ${x.due}: ${absolute(x.href)}`)],
    cta: { label: 'Open leads', href: d.href },
  }),
  password_changed: (d: { name?: string }) => ({
    subject: 'Your Global Guides password was changed',
    heading: 'Password changed',
    lines: [`${d.name ? `Hi ${d.name}, your` : 'Your'} password was just changed and other devices were signed out.`, 'If this was not you, contact your agency owner or Global Guides straight away.'],
  }),
  email_changed: (d: { name?: string; newEmail: string }) => ({
    subject: 'Your Global Guides sign-in email was changed',
    heading: 'Sign-in email changed',
    lines: [`${d.name ? `Hi ${d.name}, your` : 'Your'} sign-in email was changed to ${d.newEmail}. This address no longer signs in to your account.`, 'If this was not you, contact your agency owner or Global Guides straight away.'],
  }),
  welcome: (d: { name?: string; agencyName: string; code: string }) => ({
    subject: `${d.agencyName} is set up on Global Guides`,
    heading: 'Your agency is ready',
    lines: [`${d.name ? `Hi ${d.name}, ` : ''}${d.agencyName} is set up. Your agency ID is ${d.code}.`, 'Next steps: add your logo and colours in Settings, invite your team, then build your first trip.'],
    cta: { label: 'Sign in', href: '/login' },
  }),
  account_exists: (_d: Record<string, never>) => ({
    subject: 'You already have a Global Guides account',
    heading: 'You already have an account',
    lines: ['Someone tried to create a new agency with this email address. It already has an account, so nothing was created.', 'To get in, sign in with your password, or choose “Sign in with an email code instead” on the sign-in page.', 'If this was not you, you can ignore this email.'],
    cta: { label: 'Sign in', href: '/login' },
  }),
  // ── To customers (only when the agent clicks "Email to customer") ──
  proposal_to_customer: (d: { customerName: string; agencyName: string; tripName: string; totalText: string; validUntil?: Date | null; message?: string; href: string }) => ({
    subject: `Your trip proposal: ${d.tripName}`,
    heading: d.tripName,
    lines: list([`Dear ${d.customerName},`, d.message || `${d.agencyName} has prepared a trip proposal for you.`, `Total: ${d.totalText}`, d.validUntil && `This quote is valid until ${formatTripDate(d.validUntil.toISOString())}.`, 'Open the link to see the full plan and accept it or ask for changes.']),
    cta: { label: 'View your proposal', href: d.href },
  }),
  voucher_to_customer: (d: { customerName: string; agencyName: string; tripName: string; code: string; message?: string }) => ({
    subject: `Your booking voucher: ${d.tripName} (${d.code})`,
    heading: 'Your booking voucher',
    lines: list([`Dear ${d.customerName},`, d.message || `Your voucher for ${d.tripName} is attached.`, `Booking reference: ${d.code}`, `Questions? Reply to this email to reach ${d.agencyName}.`]),
  }),
} satisfies Record<string, (d: any) => Rendered>;

export type Template = keyof typeof TEMPLATES;
export type TemplateData<T extends Template> = Parameters<(typeof TEMPLATES)[T]>[0];

function absolute(href: string): string {
  return /^https?:\/\//i.test(href) ? href : `${appUrl()}${href.startsWith('/') ? '' : '/'}${href}`;
}
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function brandColour(hex?: string | null): { bg: string; fg: string } {
  const bg = hex && /^#[0-9a-f]{6}$/i.test(hex) ? hex : '#0369A1';
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(bg.slice(i, i + 2), 16));
  return { bg, fg: 0.299 * r! + 0.587 * g! + 0.114 * b! > 160 ? '#111111' : '#ffffff' };   // dark text on a light brand colour
}

function render(r: Rendered, agency?: AgencyBrand): { text: string; html: string } {
  const name = agency?.name ?? 'Global Guides DMC';
  const contact = list([agency?.supportPhone, agency?.supportEmail ?? agency?.email]).join(' · ');
  const text = [r.heading, '', ...r.lines, ...(r.cta ? ['', `${r.cta.label}: ${absolute(r.cta.href)}`] : []), '', '--', name, ...(contact ? [contact] : [])].join('\n');
  const { bg, fg } = brandColour(agency?.primaryColor);
  // Only a hosted https logo: data: URIs are blocked by most mail apps, so the name shows instead.
  const logo = agency?.logoUrl && /^https:\/\//i.test(agency.logoUrl) ? `<img src="${esc(agency.logoUrl)}" alt="${esc(name)}" height="32" style="display:block;max-height:32px">` : `<strong style="font-size:16px">${esc(name)}</strong>`;
  const html = `<div style="font-family:Arial,sans-serif;color:#111;max-width:560px;margin:0 auto">
<div style="background:${bg};color:${fg};padding:16px 20px">${logo}</div>
<div style="padding:20px;border:1px solid #e5e5e5;border-top:0">
<h1 style="font-size:18px;margin:0 0 12px">${esc(r.heading)}</h1>
${r.lines.map((l) => `<p style="margin:0 0 10px;line-height:1.5">${esc(l)}</p>`).join('\n')}
${r.cta ? `<p style="margin:18px 0 6px"><a href="${esc(absolute(r.cta.href))}" style="background:${bg};color:${fg};padding:10px 16px;text-decoration:none;display:inline-block;font-weight:bold">${esc(r.cta.label)}</a></p>` : ''}
<p style="margin:18px 0 0;font-size:12px;color:#666">${esc(name)}${contact ? ` · ${esc(contact)}` : ''}</p>
</div></div>`;
  return { text, html };
}

async function log(row: { agencyId?: string | null; to: string; template: string; subject: string; status: 'SENT' | 'FAILED' | 'SKIPPED'; error?: string }) {
  try { await db.emailLog.create({ data: { ...row, to: row.to.slice(0, 500), error: row.error?.slice(0, 500) } }); }
  catch (e) { console.error('[email] could not write EmailLog', (e as Error)?.message); }
}

/** Renders, sends and logs one notification. Never throws. */
export async function sendNotification<T extends Template>(args: {
  template: T; to: string | string[]; data: TemplateData<T>;
  agency?: AgencyBrand; replyTo?: string; attachments?: Array<{ filename: string; content: string }>;
}): Promise<{ status: 'SENT' | 'FAILED' | 'SKIPPED' }> {
  const to = (Array.isArray(args.to) ? args.to : [args.to]).map((x) => x?.trim()).filter(Boolean) as string[];
  let subject: string = args.template;
  try {
    const r = (TEMPLATES[args.template] as (d: TemplateData<T>) => Rendered)(args.data);
    subject = r.subject.replace(/[\r\n]+/g, ' ').slice(0, 200);   // names come from public forms
    const toText = to.join(', ');
    if (!to.length) { await log({ agencyId: args.agency?.id, to: '-', template: args.template, subject, status: 'SKIPPED', error: 'no recipient' }); return { status: 'SKIPPED' }; }
    if (!emailIsLive()) { await log({ agencyId: args.agency?.id, to: toText, template: args.template, subject, status: 'SKIPPED', error: 'email off (no RESEND_API_KEY)' }); return { status: 'SKIPPED' }; }
    const { text, html } = render(r, args.agency);
    await sendEmail({
      to, subject, text, html, attachments: args.attachments,
      fromName: args.agency?.name, replyTo: args.replyTo ?? args.agency?.supportEmail ?? args.agency?.email ?? undefined,
    });
    await log({ agencyId: args.agency?.id, to: toText, template: args.template, subject, status: 'SENT' });
    return { status: 'SENT' };
  } catch (e) {
    console.error(`[email] ${args.template} failed:`, (e as Error)?.message);
    await log({ agencyId: args.agency?.id, to: to.join(', ') || '-', template: args.template, subject, status: 'FAILED', error: (e as Error)?.message });
    return { status: 'FAILED' };
  }
}

/**
 * Emails agency staff who have not opted out (User.emailNotifications). userId given: that user;
 * otherwise every AGENCY_OWNER of the agency. Uses the agency's branding. Never throws.
 */
export async function notifyStaff<T extends Template>(args: { agencyId: string; userId?: string | null; template: T; data: TemplateData<T> }): Promise<void> {
  try {
    const [agency, users] = await Promise.all([
      db.agency.findUnique({ where: { id: args.agencyId }, select: { id: true, name: true, logoUrl: true, primaryColor: true, supportEmail: true, email: true, supportPhone: true } }),
      db.user.findMany({
        where: { agencyId: args.agencyId, emailNotifications: true, ...(args.userId ? { id: args.userId } : { role: 'AGENCY_OWNER' }) },
        select: { email: true },
      }),
    ]);
    if (!agency || !users.length) return;
    await sendNotification({ template: args.template, to: users.map((u) => u.email), data: args.data, agency });
  } catch (e) {
    console.error('[email] notifyStaff failed:', (e as Error)?.message);
  }
}

/** Plain alert to PLATFORM_ALERT_EMAIL (group quotes, booking failures, new sign-ups, errors). Never throws. */
export async function notifyPlatform(subject: string, text: string): Promise<void> {
  const to = platformAlertEmail();
  if (!emailIsLive()) { await log({ to, template: 'platform_alert', subject, status: 'SKIPPED', error: 'email off (no RESEND_API_KEY)' }); return; }
  try {
    await sendEmail({ to, subject, text });
    await log({ to, template: 'platform_alert', subject, status: 'SENT' });
  } catch (e) {
    await log({ to, template: 'platform_alert', subject, status: 'FAILED', error: (e as Error)?.message });
  }
}
