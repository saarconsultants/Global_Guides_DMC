'use server';
import { db } from '@/lib/db/client';
import { checkPermission } from '@/lib/auth/permissions';
import { revalidatePath } from 'next/cache';
import { isValidRule, type MarkupRule, PRODUCT_KEYS } from '@/lib/markup';
import { isSupportedCurrency } from '@/lib/money';
import { parseBusinessForm } from '@/lib/settings/business';
import { isSafeImageUrl } from '@/lib/safe-url';

type Result = { ok: true } | { ok: false; error: string };
const HEX = /^#[0-9a-fA-F]{6}$/;
const field = (fd: FormData, k: string, max: number) => String(fd.get(k) ?? '').trim().slice(0, max);

// Returns { ok, error } instead of throwing: thrown messages are hidden from the browser in production.
export async function saveAgencyBrandingAction(formData: FormData): Promise<Result> {
  const r = await checkPermission('settings.branding');
  if (!r.ok) return r;
  const name         = field(formData, 'name', 120);
  const tagline      = field(formData, 'tagline', 160);
  const logoUrl      = String(formData.get('logoUrl') ?? '').trim();
  const primaryColor = field(formData, 'primaryColor', 7);
  const accentColor  = field(formData, 'accentColor', 7);
  const footerText   = field(formData, 'footerText', 300);
  const supportEmail = field(formData, 'supportEmail', 200);
  const supportPhone = field(formData, 'supportPhone', 30);

  if (!name) return { ok: false, error: 'Enter your agency name.' };
  if (primaryColor && !HEX.test(primaryColor)) return { ok: false, error: 'The primary colour must be a hex value like #0369A1.' };
  if (accentColor && !HEX.test(accentColor)) return { ok: false, error: 'The accent colour must be a hex value like #C9A24A.' };
  if (supportEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(supportEmail)) return { ok: false, error: 'Enter a valid support email, or leave it empty.' };
  // An uploaded PNG/JPG/SVG (data URL, ~250 KB file) or a web link. Anything else would not show on PDFs.
  if (logoUrl && !/^data:image\/(png|jpeg|svg\+xml);base64,/i.test(logoUrl) && !(/^https?:\/\/\S+$/i.test(logoUrl) && isSafeImageUrl(logoUrl)) && !/^\/brand\/[\w.-]+$/.test(logoUrl)) {
    return { ok: false, error: 'Upload a PNG, JPG or SVG logo, or paste a public web link starting with https://.' };
  }
  if (logoUrl.length > 400_000) return { ok: false, error: 'That logo is too large. Use one under 250 KB.' };

  await db.agency.update({
    where: { id: r.actor.agencyId },
    data: {
      name, tagline: tagline || null, logoUrl: logoUrl || null,
      primaryColor: primaryColor || null, accentColor: accentColor || null,
      footerText: footerText || null, supportEmail: supportEmail || null, supportPhone: supportPhone || null,
    },
  });
  revalidatePath('/settings');
  revalidatePath('/', 'layout');
  return { ok: true };
}

export async function saveSalesSettingsAction(formData: FormData): Promise<Result> {
  const r = await checkPermission('settings.markup');
  if (!r.ok) return r;
  const defaultPct = parseFloat(String(formData.get('markupPct') ?? ''));
  if (isNaN(defaultPct) || defaultPct < 0 || defaultPct > 100) return { ok: false, error: 'Default markup must be between 0 and 100%.' };

  const overrides: Record<string, number> = {};
  for (const t of PRODUCT_KEYS) {
    const raw = String(formData.get(`markup_${t}`) ?? '').trim();
    if (raw === '') continue;
    const v = parseFloat(raw);
    if (isNaN(v) || v < 0 || v > 100) return { ok: false, error: 'Each product markup must be between 0 and 100%, or empty.' };
    overrides[t] = v;
  }

  // Destination / season override rules (serialized JSON from the editor)
  let rules: MarkupRule[] = [];
  const rulesRaw = String(formData.get('markupRules') ?? '').trim();
  if (rulesRaw) {
    try {
      const parsed = JSON.parse(rulesRaw);
      // A reversed date range would never match a trip; swap it rather than keep a dead rule.
      if (Array.isArray(parsed)) rules = parsed.filter(isValidRule).map((x) => (x.start && x.end && x.end < x.start ? { ...x, start: x.end, end: x.start } : x));
    } catch { return { ok: false, error: 'The destination and season rules could not be read. Reload the page and try again.' }; }
  }

  const validityDays = parseInt(String(formData.get('quoteValidityDays') ?? ''), 10);
  if (!Number.isInteger(validityDays) || validityDays < 1 || validityDays > 90) return { ok: false, error: 'Quote validity must be between 1 and 90 days.' };

  // Visa fee in whole rupees per traveller per visa; empty or 0 = visa is information only.
  const visaRaw = String(formData.get('visaFeeRupees') ?? '').trim();
  const visaRupees = visaRaw === '' ? 0 : Number(visaRaw);
  if (!Number.isInteger(visaRupees) || visaRupees < 0 || visaRupees > 100_000) return { ok: false, error: 'Visa fee must be a whole number of rupees between 0 and 1,00,000.' };

  const currencyRaw = String(formData.get('currency') ?? '').toUpperCase().trim();
  const currency = isSupportedCurrency(currencyRaw) ? currencyRaw : undefined;
  if (currency) {
    const c = await checkPermission('settings.currency');
    if (!c.ok) return c;
  }

  await db.agency.update({
    where: { id: r.actor.agencyId },
    data: {
      markupPct: defaultPct,
      markupConfigJson: Object.keys(overrides).length ? JSON.stringify(overrides) : null,
      markupRulesJson: rules.length ? JSON.stringify(rules) : null,
      quoteValidityDays: validityDays,
      visaFeePaise: BigInt(visaRupees) * 100n,
      ...(currency ? { currency } : {}),
    },
  });
  revalidatePath('/settings');
  revalidatePath('/settings/sales');
  revalidatePath('/', 'layout');
  return { ok: true };
}

/** Business details, tax rates and document texts (Settings › Business & tax). */
export async function saveBusinessSettingsAction(formData: FormData): Promise<Result> {
  const r = await checkPermission('settings.tax');
  if (!r.ok) return r;
  const parsed = parseBusinessForm((k) => formData.get(k));
  if (!parsed.ok) return parsed;
  await db.agency.update({ where: { id: r.actor.agencyId }, data: parsed.data });
  revalidatePath('/settings/business');
  return { ok: true };
}
