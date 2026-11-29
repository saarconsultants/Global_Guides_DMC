'use server';
import { randomBytes } from 'node:crypto';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { db } from '@/lib/db/client';
import { requireSuperAdmin } from '@/lib/auth/ctx';
import { adminAudit } from '@/lib/db/audit';
import { withAgencyCodeRetry } from '@/lib/db/agency-code';
import { sendNotification, notifyStaff } from '@/lib/email/notify';
import { checkWalletAdjust, formatRupeesExact } from '@/lib/admin/wallet-adjust';
import { PRODUCT_TYPES, APPLIES_TO } from '@/components/admin/commission-labels';
import { REGIONS, CATEGORIES, DEFAULT_PRICE_NOTE } from '@/components/admin/template-options';

// Every action returns { ok, error } instead of throwing: thrown messages are hidden in production.
type Result = { ok: true } | { ok: false; error: string };
const fail = (error: string): Result => ({ ok: false, error });
// View as agency is look-only (DECISIONS): platform changes wait until the admin stops viewing.
const STOP_VIEWING = 'Stop viewing as an agency first.';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const INVITE_DAYS = 7;

const STATUS_WORD: Record<string, string> = { ACTIVE: 'active', PENDING: 'pending', SUSPENDED: 'suspended' };

export async function setAgencyStatusAction(agencyId: string, formData: FormData): Promise<Result> {
  const admin = await requireSuperAdmin();
  if (admin.impersonating) return fail(STOP_VIEWING);
  const status = String(formData.get('status') ?? '');
  if (!STATUS_WORD[status]) return fail('Choose a status.');
  const before = await db.agency.findUnique({ where: { id: agencyId }, select: { status: true } });
  if (!before) return fail('That agency no longer exists.');
  if (before.status === status) return { ok: true };
  await db.$transaction(async (tx) => {
    await tx.agency.update({ where: { id: agencyId }, data: { status } });
    await adminAudit(admin, { action: `agency.${STATUS_WORD[status]}`, agencyId, meta: { from: before.status, to: status } }, tx);
  });
  revalidatePath('/admin/agencies');
  revalidatePath(`/admin/agencies/${agencyId}`);
  return { ok: true };
}

/** Creates an owner invite for the agency (replacing any unused owner invite) and emails it. */
async function issueOwnerInvite(agencyId: string, agencyName: string, email: string) {
  const token = randomBytes(24).toString('base64url');
  const expiresAt = new Date(Date.now() + INVITE_DAYS * 24 * 60 * 60 * 1000);
  await db.$transaction([
    db.invite.deleteMany({ where: { agencyId, role: 'AGENCY_OWNER', acceptedAt: null } }),
    db.invite.create({ data: { agencyId, email, role: 'AGENCY_OWNER', token, expiresAt } }),
  ]);
  const sent = await sendNotification({
    template: 'team_invite', to: email,
    data: { agencyName, roleLabel: 'the owner', inviterName: 'Global Guides DMC', expiresAt, href: `/invite/${token}` },
  });
  return sent.status;
}

export async function createAgencyManualAction(_prev: { error?: string } | null, formData: FormData): Promise<{ error?: string }> {
  const admin = await requireSuperAdmin();
  if (admin.impersonating) return { error: STOP_VIEWING };
  const name    = String(formData.get('name') ?? '').trim().slice(0, 120);
  const email   = String(formData.get('email') ?? '').trim().toLowerCase();
  const contact = String(formData.get('contact') ?? '').trim().slice(0, 40) || null;
  const markupRaw = String(formData.get('markupPct') ?? '').trim();
  const markup  = markupRaw === '' ? 15 : Number(markupRaw);
  if (!name) return { error: 'Enter the agency name.' };
  if (!EMAIL_RE.test(email)) return { error: 'Enter a valid owner email address.' };
  if (!Number.isFinite(markup) || markup < 0 || markup > 100) return { error: 'Default markup must be between 0 and 100%.' };

  // One email = one user = one agency. Check before creating anything, so no ownerless agency is left behind.
  if (await db.user.findUnique({ where: { email }, select: { id: true } })) return { error: 'Someone already signs in with that email. Use a different email for the new agency owner.' };
  if (await db.agency.findFirst({ where: { email: { equals: email, mode: 'insensitive' } }, select: { id: true } })) return { error: 'An agency with that email already exists. Open it from the Agencies list.' };

  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 48) || `agency-${Date.now().toString(36)}`;
  const slugTaken = await db.agency.findUnique({ where: { slug }, select: { id: true } });
  const finalSlug = slugTaken ? `${slug}-${randomBytes(3).toString('hex')}` : slug;

  const agency = await withAgencyCodeRetry((code) => db.agency.create({
    data: { code, slug: finalSlug, name, email, contact, status: 'ACTIVE', markupPct: markup, primaryColor: '#0369A1', accentColor: '#C9A24A' },
  }));
  await adminAudit(admin, { action: 'agency.create', agencyId: agency.id, meta: { name, email, code: agency.code, markupPct: markup } });
  const status = await issueOwnerInvite(agency.id, name, email);
  revalidatePath('/admin/agencies');
  redirect(`/admin/agencies/${agency.id}?invite=${status.toLowerCase()}`);
}

/** New owner invite for an agency that has nobody signed up yet (lost or expired link, or a corrected email). */
export async function sendOwnerInviteAction(agencyId: string, formData: FormData): Promise<Result> {
  const admin = await requireSuperAdmin();
  if (admin.impersonating) return fail(STOP_VIEWING);
  const email = String(formData.get('email') ?? '').trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return fail('Enter a valid email address.');
  const agency = await db.agency.findUnique({ where: { id: agencyId }, select: { id: true, name: true, _count: { select: { users: true } } } });
  if (!agency) return fail('That agency no longer exists.');
  if (agency._count.users > 0) return fail('This agency already has team members. Its owner invites more people from Settings, Team.');
  if (await db.user.findUnique({ where: { email }, select: { id: true } })) return fail('Someone already signs in with that email. Use a different one.');
  const status = await issueOwnerInvite(agency.id, agency.name, email);
  await adminAudit(admin, { action: 'agency.invite', agencyId, meta: { email, emailStatus: status } });
  revalidatePath(`/admin/agencies/${agencyId}`);
  return status === 'SENT' ? { ok: true } : fail(status === 'SKIPPED'
    ? 'Invite created, but email is switched off. Copy the invite link below and send it to the owner yourself.'
    : 'Invite created, but the email could not be sent. Copy the invite link below and send it to the owner yourself.');
}

export async function updateAgencyMarkupAction(agencyId: string, formData: FormData): Promise<Result> {
  const admin = await requireSuperAdmin();
  if (admin.impersonating) return fail(STOP_VIEWING);
  const markupPct = Number(String(formData.get('markupPct') ?? '').trim());
  if (!Number.isFinite(markupPct) || markupPct < 0 || markupPct > 100) return fail('Markup must be between 0 and 100%.');
  const before = await db.agency.findUnique({ where: { id: agencyId }, select: { markupPct: true } });
  if (!before) return fail('That agency no longer exists.');
  await db.agency.update({ where: { id: agencyId }, data: { markupPct } });
  await adminAudit(admin, { action: 'agency.markup', agencyId, meta: { from: before.markupPct, to: markupPct } });
  revalidatePath(`/admin/agencies/${agencyId}`);
  return { ok: true };
}

/** Name, contact email and phone on the agency record (not anyone's sign-in email). */
export async function updateAgencyDetailsAction(agencyId: string, formData: FormData): Promise<Result> {
  const admin = await requireSuperAdmin();
  if (admin.impersonating) return fail(STOP_VIEWING);
  const name = String(formData.get('name') ?? '').trim().slice(0, 120);
  const email = String(formData.get('email') ?? '').trim().toLowerCase();
  const contact = String(formData.get('contact') ?? '').trim().slice(0, 40) || null;
  if (!name) return fail('Enter the agency name.');
  if (!EMAIL_RE.test(email)) return fail('Enter a valid email address.');
  const before = await db.agency.findUnique({ where: { id: agencyId }, select: { name: true, email: true, contact: true } });
  if (!before) return fail('That agency no longer exists.');
  if (await db.agency.findFirst({ where: { email: { equals: email, mode: 'insensitive' }, NOT: { id: agencyId } }, select: { id: true } })) return fail('Another agency already uses that email.');
  await db.agency.update({ where: { id: agencyId }, data: { name, email, contact } });
  await adminAudit(admin, { action: 'agency.details', agencyId, meta: { from: before, to: { name, email, contact } } });
  revalidatePath('/admin/agencies');
  revalidatePath(`/admin/agencies/${agencyId}`);
  return { ok: true };
}

export async function setAgencyCreditLimitAction(agencyId: string, formData: FormData): Promise<Result> {
  const admin = await requireSuperAdmin();
  if (admin.impersonating) return fail(STOP_VIEWING);
  const raw = String(formData.get('rupees') ?? '').replace(/[₹,\s]/g, '');
  if (!/^\d+$/.test(raw)) return fail('Enter the credit limit in whole rupees, for example 50000. Use 0 for prepaid only.');
  const rupees = Number(raw);
  if (rupees > 1_00_00_00_000) return fail('That credit limit is too large. Check the amount.');
  const paise = BigInt(rupees) * 100n;
  await db.$transaction(async (tx) => {
    await tx.agency.update({ where: { id: agencyId }, data: { creditLimitPaise: paise } });
    await adminAudit(admin, { action: 'wallet.creditLimit', agencyId, amountPaise: paise }, tx);
  });
  revalidatePath(`/admin/agencies/${agencyId}`);
  return { ok: true };
}

/** Credit, refund or correction debit on an agency wallet. Rules (and the Rs 5,00,000 second confirmation) in lib/admin/wallet-adjust.ts. */
export async function adjustAgencyWalletAction(agencyId: string, formData: FormData): Promise<Result> {
  const admin = await requireSuperAdmin();
  if (admin.impersonating) return fail(STOP_VIEWING);
  const check = checkWalletAdjust({
    type: String(formData.get('type') ?? ''), amount: String(formData.get('amount') ?? ''),
    note: String(formData.get('note') ?? ''), confirmLarge: formData.get('confirmLarge') === 'yes',
  });
  if (!check.ok) return fail(check.error);
  const agency = await db.agency.findUnique({ where: { id: agencyId }, select: { id: true } });
  if (!agency) return fail('That agency no longer exists.');

  const balance = await db.$transaction(async (tx) => {
    await tx.walletTxn.create({ data: { agencyId, type: check.type, amountPaise: check.paise, note: check.note, ref: 'admin-manual', createdById: admin.userId } });
    const a = await tx.agency.update({ where: { id: agencyId }, data: { walletPaise: { increment: check.delta } }, select: { walletPaise: true } });
    await adminAudit(admin, { action: `wallet.${check.type.toLowerCase()}`, agencyId, amountPaise: check.paise, reason: check.note, meta: { balanceAfter: formatRupeesExact(a.walletPaise), secondConfirmation: check.large ? 'yes' : 'no' } }, tx);
    return a.walletPaise;
  });
  if (check.type !== 'DEBIT') {
    await notifyStaff({ agencyId, template: 'wallet_credited', data: { amountPaise: check.paise, reference: check.note, balancePaise: balance, href: '/statement' } });
  }
  revalidatePath(`/admin/agencies/${agencyId}`);
  revalidatePath('/statement');
  return { ok: true };
}

const PRODUCT_VALUES = new Set(PRODUCT_TYPES.map((p) => p.value));
const APPLIES_VALUES = new Set(APPLIES_TO.map((a) => a.value));

export async function saveCommissionRuleAction(formData: FormData): Promise<Result> {
  const admin = await requireSuperAdmin();
  if (admin.impersonating) return fail(STOP_VIEWING);
  const id = String(formData.get('id') ?? '');
  const agencyId = String(formData.get('agencyId') ?? '') || null;
  const productType = String(formData.get('productType') ?? '');
  const appliesTo = String(formData.get('appliesTo') ?? 'TOTAL');
  if (!PRODUCT_VALUES.has(productType)) return fail('Choose a product.');
  if (!APPLIES_VALUES.has(appliesTo)) return fail('Choose what the commission is calculated on.');

  const percentRaw = String(formData.get('percent') ?? '').trim();
  const percent = percentRaw === '' ? null : Number(percentRaw);
  if (percent != null && (!Number.isFinite(percent) || percent < 0 || percent > 100)) return fail('Commission % must be between 0 and 100.');

  // The UI sends the flat fee in rupees (`flatRupees`); inline edits of other fields carry the stored paise (`flatPaise`).
  let flatPaise: bigint | null = null;
  if (formData.has('flatRupees')) {
    const r = String(formData.get('flatRupees') ?? '').replace(/[₹,\s]/g, '');
    if (r !== '') {
      const n = Number(r);
      if (!Number.isFinite(n) || n < 0 || n > 10_00_000) return fail('Flat fee must be between ₹0 and ₹10,00,000.');
      flatPaise = BigInt(Math.round(n * 100));
    }
  } else {
    const p = String(formData.get('flatPaise') ?? '');
    if (/^\d+$/.test(p)) flatPaise = BigInt(p);
  }
  if (!percent && !flatPaise) return fail('Enter a commission %, a flat fee, or both.');

  const active = formData.get('active') === 'on';
  if (agencyId && !(await db.agency.findUnique({ where: { id: agencyId }, select: { id: true } }))) return fail('That agency no longer exists.');
  // Checked only for a new rule or one moved to another agency/product, so old duplicates stay editable.
  const current = id ? await db.commissionRule.findUnique({ where: { id }, select: { agencyId: true, productType: true } }) : null;
  const moving = !current || current.agencyId !== agencyId || current.productType !== productType;
  if (active && moving) {
    const clash = await db.commissionRule.findFirst({ where: { agencyId, productType, active: true, ...(id ? { NOT: { id } } : {}) }, select: { id: true } });
    if (clash) return fail(`There is already an active ${PRODUCT_TYPES.find((p) => p.value === productType)?.label.toLowerCase()} rule for ${agencyId ? 'this agency' : 'the platform'}. Change that rule instead, or turn it off first.`);
  }
  const data = { agencyId, productType, percent, flatPaise, appliesTo, active, note: String(formData.get('note') ?? '').trim().slice(0, 200) || null };
  if (id) await db.commissionRule.update({ where: { id }, data });
  else await db.commissionRule.create({ data });
  await adminAudit(admin, { action: id ? 'commission.ruleUpdate' : 'commission.ruleCreate', agencyId, meta: { productType, percent, flatFee: flatPaise != null ? formatRupeesExact(flatPaise) : null, appliesTo, active, note: data.note } });
  revalidatePath('/admin/commissions');
  if (agencyId) revalidatePath(`/admin/agencies/${agencyId}`);
  return { ok: true };
}

export async function deleteCommissionRuleAction(id: string): Promise<Result> {
  const admin = await requireSuperAdmin();
  if (admin.impersonating) return fail(STOP_VIEWING);
  const rule = await db.commissionRule.findUnique({ where: { id } });
  if (!rule) return { ok: true };
  await db.commissionRule.delete({ where: { id } });
  await adminAudit(admin, { action: 'commission.ruleDelete', agencyId: rule.agencyId, meta: { productType: rule.productType, percent: rule.percent, flatFee: rule.flatPaise != null ? formatRupeesExact(rule.flatPaise) : null } });
  revalidatePath('/admin/commissions');
  if (rule.agencyId) revalidatePath(`/admin/agencies/${rule.agencyId}`);
  return { ok: true };
}

export async function deleteTemplateAction(id: string): Promise<Result> {
  const admin = await requireSuperAdmin();
  if (admin.impersonating) return fail(STOP_VIEWING);
  const t = await db.itineraryTemplate.findUnique({ where: { id }, select: { code: true, title: true } });
  // Proposals built from it keep their content; their template link is cleared by the database.
  await db.itineraryTemplate.deleteMany({ where: { id } });
  if (t) await adminAudit(admin, { action: 'template.delete', meta: { templateId: id, code: t.code, title: t.title } });
  revalidatePath('/admin/templates');
  revalidatePath('/suggested');
  return { ok: true };
}

/** Delete from the edit page, then go back to the list (the edit page no longer exists). */
export async function deleteTemplateRedirectAction(id: string) {
  if (!(await deleteTemplateAction(id)).ok) return;
  redirect('/admin/templates');
}

export async function toggleTemplatePublishedAction(id: string, formData: FormData): Promise<Result> {
  const admin = await requireSuperAdmin();
  if (admin.impersonating) return fail(STOP_VIEWING);
  // The form says which state it wants, so a double click can't publish and then unpublish.
  const published = formData.get('published') === 'on';
  const r = await db.itineraryTemplate.updateMany({ where: { id }, data: { published } });
  if (r.count) await adminAudit(admin, { action: published ? 'template.publish' : 'template.unpublish', meta: { templateId: id } });
  revalidatePath('/admin/templates');
  revalidatePath('/suggested');
  return { ok: true };
}

export async function saveTemplateRedirectAction(_prev: { error?: string } | null, formData: FormData): Promise<{ error?: string }> {
  const admin = await requireSuperAdmin();
  if (admin.impersonating) return { error: STOP_VIEWING };
  let id = String(formData.get('id') ?? '');
  const isNew = !id;
  const title = String(formData.get('title') ?? '').trim();
  const blurb = String(formData.get('blurb') ?? '').trim();
  const region = String(formData.get('region') ?? '');
  const category = String(formData.get('category') ?? '');
  const totalNights = Number(formData.get('totalNights'));
  const price = Number(String(formData.get('startingPriceRupees') ?? '').replace(/[₹,\s]/g, ''));
  const code = String(formData.get('code') ?? '').trim().toUpperCase().slice(0, 40);
  const hero = String(formData.get('hero') ?? '').trim();
  const priceNote = String(formData.get('priceNote') ?? '').trim().slice(0, 120) || DEFAULT_PRICE_NOTE;

  if (!title) return { error: 'Enter a title.' };
  if (title.length > 80) return { error: 'Keep the title to 80 characters, so the flyer fits on one page.' };
  if (!blurb) return { error: 'Enter a one-line pitch.' };
  if (blurb.length > 280) return { error: 'Keep the pitch to 280 characters, so the flyer fits on one page.' };
  if (!REGIONS.includes(region)) return { error: 'Choose a region.' };
  if (!CATEGORIES.includes(category)) return { error: 'Choose a category.' };
  if (!Number.isInteger(totalNights) || totalNights < 1 || totalNights > 60) return { error: 'Total nights must be a whole number from 1 to 60.' };
  if (!Number.isInteger(price) || price < 1 || price > 1_00_00_000) return { error: 'Starting price must be a whole number of rupees, for example 85000.' };
  if (hero && !/^https:\/\//i.test(hero)) return { error: 'The hero image address must start with https://' };
  let destinations: unknown;
  try { destinations = JSON.parse(String(formData.get('destinations') ?? '[]')); } catch { destinations = null; }
  if (!Array.isArray(destinations) || destinations.length === 0) return { error: 'Add at least one destination.' };
  if (code && !/^[A-Z0-9-]+$/.test(code)) return { error: 'Code can use letters, numbers and dashes only.' };
  if (code) {
    const taken = await db.itineraryTemplate.findUnique({ where: { code }, select: { id: true } });
    if (taken && taken.id !== id) return { error: 'That code is already used by another template. Choose another, or leave it blank.' };
  }

  // daysJson/visaJson/insuranceJson are not edited here and keep their stored values.
  const data = {
    title, region, category, totalNights, blurb, priceNote,
    startingPricePaise: BigInt(price) * 100n,
    destinations: JSON.stringify(destinations),
    published: formData.get('published') === 'on',
    hero: hero || null,
  };
  if (id) {
    const r = await db.itineraryTemplate.updateMany({ where: { id }, data: { ...data, ...(code ? { code } : {}) } });
    if (r.count === 0) return { error: 'This template no longer exists.' };
  } else {
    id = (await db.itineraryTemplate.create({ data: { ...data, code: code || `TPL-${Date.now().toString(36).toUpperCase()}`, daysJson: '[]', visaJson: '[]', insuranceJson: '{}' }, select: { id: true } })).id;
  }
  await adminAudit(admin, { action: isNew ? 'template.create' : 'template.update', meta: { templateId: id, code: code || null, startingPrice: formatRupeesExact(data.startingPricePaise), published: data.published } });
  revalidatePath('/admin/templates');
  revalidatePath('/suggested');
  redirect('/admin/templates');
}

const INBOX_STATUSES = ['NEW', 'FOLLOWUP', 'QUOTED', 'LOST'];

/** Platform inbox: move a group quote request along (new, in progress, quoted, closed). */
export async function setGroupRequestStatusAction(leadId: string, formData: FormData): Promise<Result> {
  const admin = await requireSuperAdmin();
  if (admin.impersonating) return fail(STOP_VIEWING);
  const status = String(formData.get('status') ?? '');
  if (!INBOX_STATUSES.includes(status)) return fail('Choose a status.');
  // The platform's status lives in the audit log (latest inbox.status row wins), never in Lead.status:
  // that column is the agency's own CRM stage for the same lead.
  const lead = await db.lead.findFirst({ where: { id: leadId, source: { in: ['group_request', 'adhoc-group'] } }, select: { agencyId: true } });
  if (!lead) return fail('That request no longer exists.');
  await adminAudit(admin, { action: 'inbox.status', agencyId: lead.agencyId, meta: { leadId, status } });
  revalidatePath('/admin/inbox');
  return { ok: true };
}
