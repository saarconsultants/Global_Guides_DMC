'use server';
import { db } from '@/lib/db/client';
import { requireSuperAdmin } from '@/lib/auth/ctx';
import { revalidatePath } from 'next/cache';
import { adminAudit } from '@/lib/db/audit';

export async function setAgencyStatusAction(agencyId: string, formData: FormData) {
  const actor = await requireSuperAdmin();
  const status = String(formData.get('status') ?? 'ACTIVE');
  if (!['ACTIVE', 'PENDING', 'SUSPENDED'].includes(status)) return { ok: false, error: 'Pick a valid status.' };
  const before = await db.agency.findUnique({ where: { id: agencyId }, select: { status: true } });
  await db.agency.update({ where: { id: agencyId }, data: { status } });
  await adminAudit(actor, { action: 'agency.status', agencyId, meta: { from: before?.status, to: status } });
  revalidatePath('/admin/agencies');
  revalidatePath(`/admin/agencies/${agencyId}`);
}

export async function createAgencyManualAction(formData: FormData) {
  const actor = await requireSuperAdmin();
  const name    = String(formData.get('name') ?? '').trim();
  const email   = String(formData.get('email') ?? '').trim().toLowerCase();
  const contact = (formData.get('contact') as string) || null;
  const markup  = parseFloat(String(formData.get('markupPct') ?? '15')) || 15;
  if (!name || !email) throw new Error('Agency name and email are required');

  const count = await db.agency.count();
  const code  = `GGN${String(count + 1).padStart(6, '0')}`;
  const slug  = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 48) || `agency-${Date.now().toString(36)}`;
  const slugTaken = await db.agency.findUnique({ where: { slug } });
  const finalSlug = slugTaken ? `${slug}-${Date.now().toString(36).slice(-4)}` : slug;

  const agency = await db.agency.create({
    data: {
      code, slug: finalSlug, name, email, contact,
      status: 'ACTIVE', markupPct: markup,
      primaryColor: '#0369A1', accentColor: '#C9A24A',
    },
  });
  await adminAudit(actor, { action: 'agency.create', agencyId: agency.id, meta: { name, email, markupPct: markup } });
  revalidatePath('/admin/agencies');
  const { redirect } = await import('next/navigation');
  redirect(`/admin/agencies/${agency.id}`);
}

export async function updateAgencyMarkupAction(agencyId: string, formData: FormData) {
  const actor = await requireSuperAdmin();
  const markupPct = parseFloat(String(formData.get('markupPct') ?? '15'));
  if (isNaN(markupPct) || markupPct < 0 || markupPct > 100) return { ok: false, error: 'Markup must be between 0 and 100.' };
  const before = await db.agency.findUnique({ where: { id: agencyId }, select: { markupPct: true } });
  await db.agency.update({ where: { id: agencyId }, data: { markupPct } });
  await adminAudit(actor, { action: 'agency.markup', agencyId, meta: { from: before?.markupPct, to: markupPct } });
  revalidatePath(`/admin/agencies/${agencyId}`);
}

export async function setAgencyCreditLimitAction(agencyId: string, formData: FormData) {
  const actor = await requireSuperAdmin();
  const rupees = Number(String(formData.get('rupees') ?? ''));
  if (!Number.isFinite(rupees) || rupees < 0 || rupees > 1_00_00_00_000) return { ok: false, error: 'Credit limit must be 0 or more.' };
  const creditLimitPaise = BigInt(Math.round(rupees)) * 100n;
  const before = await db.agency.findUnique({ where: { id: agencyId }, select: { creditLimitPaise: true } });
  await db.agency.update({ where: { id: agencyId }, data: { creditLimitPaise } });
  await adminAudit(actor, { action: 'agency.creditLimit', agencyId, amountPaise: creditLimitPaise, meta: { fromPaise: before?.creditLimitPaise.toString() } });
  revalidatePath(`/admin/agencies/${agencyId}`);
}

export async function creditAgencyWalletAction(agencyId: string, formData: FormData) {
  const actor = await requireSuperAdmin();
  const rupees = parseInt(String(formData.get('rupees') ?? '0'), 10);
  if (!rupees || rupees < 0) return { ok: false, error: 'Enter an amount of at least ₹1.' };
  const note = (formData.get('note') as string) || 'Admin manual credit';
  const paise = BigInt(rupees * 100);
  await db.$transaction(async (tx) => {
    // ref stays 'admin-manual': the agency sees it on its statement, so no internal ids there.
    await tx.walletTxn.create({ data: { agencyId, type: 'CREDIT', amountPaise: paise, note, ref: 'admin-manual', createdById: actor.userId } });
    await tx.agency.update({ where: { id: agencyId }, data: { walletPaise: { increment: paise } } });
    await adminAudit(actor, { action: 'wallet.credit', agencyId, amountPaise: paise, reason: note }, tx);
  });
  revalidatePath(`/admin/agencies/${agencyId}`);
}

export async function saveCommissionRuleAction(formData: FormData) {
  const actor = await requireSuperAdmin();
  const id = String(formData.get('id') ?? '');
  // The UI collects the flat fee in rupees (`flatRupees`); storage stays in paise.
  // `flatPaise` is still accepted for any caller that already sends paise.
  const flatRupeesRaw = String(formData.get('flatRupees') ?? '').trim();
  const flatRupees = flatRupeesRaw ? parseFloat(flatRupeesRaw) : NaN;
  const flatPaise = Number.isFinite(flatRupees)
    ? BigInt(Math.round(flatRupees * 100))
    : formData.get('flatPaise') ? BigInt(formData.get('flatPaise') as string) : null;
  const data = {
    agencyId: (formData.get('agencyId') as string) || null,
    productType: String(formData.get('productType') ?? 'INVOICE_TOTAL'),
    percent: formData.get('percent') ? parseFloat(String(formData.get('percent'))) : null,
    flatPaise,
    appliesTo: String(formData.get('appliesTo') ?? 'TOTAL'),
    active: formData.get('active') === 'on',
    note: (formData.get('note') as string) || null,
  };
  // One rule per agency + product, so the applied rate is never a coin toss between duplicates.
  // An edit is only checked when it moves the rule to another agency/product, so old duplicates stay editable.
  const current = id ? await db.commissionRule.findUnique({ where: { id }, select: { agencyId: true, productType: true } }) : null;
  const moving = !id || current?.agencyId !== data.agencyId || current?.productType !== data.productType;
  const clash = moving ? await db.commissionRule.findFirst({ where: { agencyId: data.agencyId, productType: data.productType, ...(id && { id: { not: id } }) } }) : null;
  if (id && clash) return;   // changing a rule's product onto one that already has a rule: keep both as they are
  const target = id || clash?.id;
  const saved = target ? await db.commissionRule.update({ where: { id: target }, data }) : await db.commissionRule.create({ data });
  await adminAudit(actor, { action: target ? 'commission.rule.update' : 'commission.rule.create', agencyId: data.agencyId, meta: { ruleId: saved.id, productType: data.productType, percent: data.percent, flatPaise: data.flatPaise?.toString() ?? null, active: data.active } });
  revalidatePath('/admin/commissions');
  if (data.agencyId) revalidatePath(`/admin/agencies/${data.agencyId}`);
}

export async function deleteCommissionRuleAction(id: string) {
  const actor = await requireSuperAdmin();
  const rule = await db.commissionRule.findUnique({ where: { id }, select: { agencyId: true, productType: true, percent: true, flatPaise: true } });
  await db.commissionRule.delete({ where: { id } });
  await adminAudit(actor, { action: 'commission.rule.delete', agencyId: rule?.agencyId, meta: { ruleId: id, productType: rule?.productType, percent: rule?.percent, flatPaise: rule?.flatPaise?.toString() ?? null } });
  revalidatePath('/admin/commissions');
  if (rule?.agencyId) revalidatePath(`/admin/agencies/${rule.agencyId}`);
}

export async function saveTemplateAction(formData: FormData) {
  const actor = await requireSuperAdmin();
  const id = String(formData.get('id') ?? '');
  const data: any = {
    code:          String(formData.get('code')          ?? `TPL-${Date.now().toString(36).toUpperCase()}`),
    title:         String(formData.get('title')         ?? 'Untitled template'),
    region:        String(formData.get('region')        ?? 'EUROPE'),
    category:      String(formData.get('category')      ?? 'LEISURE'),
    totalNights:   parseInt(String(formData.get('totalNights') ?? '7'), 10),
    startingPricePaise: BigInt(parseInt(String(formData.get('startingPriceRupees') ?? '0'), 10) * 100),
    blurb:         String(formData.get('blurb')         ?? ''),
    destinations:  String(formData.get('destinations')  ?? '[]'),
    daysJson:      String(formData.get('daysJson')      ?? '[]'),
    visaJson:      String(formData.get('visaJson')      ?? '[]'),
    insuranceJson: String(formData.get('insuranceJson') ?? '{}'),
    published:     formData.get('published') === 'on',
    hero:          (formData.get('hero') as string) || null,
  };
  const saved = id ? await db.itineraryTemplate.update({ where: { id }, data }) : await db.itineraryTemplate.create({ data });
  await adminAudit(actor, { action: id ? 'template.update' : 'template.create', meta: { templateId: saved.id, code: data.code, startingPricePaise: data.startingPricePaise.toString(), published: data.published } });
  revalidatePath('/admin/templates');
  revalidatePath('/suggested');
}

export async function deleteTemplateAction(id: string) {
  const actor = await requireSuperAdmin();
  const t = await db.itineraryTemplate.delete({ where: { id } });
  await adminAudit(actor, { action: 'template.delete', meta: { templateId: id, code: t.code, title: t.title } });
  revalidatePath('/admin/templates');
  revalidatePath('/suggested');
}

/** Delete from the edit page, then go back to the list (the edit page no longer exists). */
export async function deleteTemplateRedirectAction(id: string) {
  await deleteTemplateAction(id);
  const { redirect } = await import('next/navigation');
  redirect('/admin/templates');
}

export async function toggleTemplatePublishedAction(id: string) {
  const actor = await requireSuperAdmin();
  const t = await db.itineraryTemplate.findUnique({ where: { id }, select: { published: true } });
  if (!t) return;
  await db.itineraryTemplate.update({ where: { id }, data: { published: !t.published } });
  await adminAudit(actor, { action: t.published ? 'template.unpublish' : 'template.publish', meta: { templateId: id } });
  revalidatePath('/admin/templates');
  revalidatePath('/suggested');
}

export async function saveTemplateRedirectAction(formData: FormData) {
  const actor = await requireSuperAdmin();
  const id = String(formData.get('id') ?? '');
  const data: any = {
    code:          String(formData.get('code')          || `TPL-${Date.now().toString(36).toUpperCase()}`),
    title:         String(formData.get('title')         ?? 'Untitled template'),
    region:        String(formData.get('region')        ?? 'EUROPE'),
    category:      String(formData.get('category')      ?? 'LEISURE'),
    totalNights:   parseInt(String(formData.get('totalNights') ?? '7'), 10),
    startingPricePaise: BigInt(parseInt(String(formData.get('startingPriceRupees') ?? '0'), 10) * 100),
    blurb:         String(formData.get('blurb')         ?? ''),
    destinations:  String(formData.get('destinations')  ?? '[]'),
    daysJson:      String(formData.get('daysJson')      ?? '[]'),
    visaJson:      String(formData.get('visaJson')      ?? '[]'),
    insuranceJson: String(formData.get('insuranceJson') ?? '{}'),
    published:     formData.get('published') === 'on',
    hero:          (formData.get('hero') as string) || null,
  };
  const saved = id ? await db.itineraryTemplate.update({ where: { id }, data }) : await db.itineraryTemplate.create({ data });
  await adminAudit(actor, { action: id ? 'template.update' : 'template.create', meta: { templateId: saved.id, code: data.code, startingPricePaise: data.startingPricePaise.toString(), published: data.published } });
  revalidatePath('/admin/templates');
  revalidatePath('/suggested');
  const { redirect } = await import('next/navigation');
  redirect('/admin/templates');
}
