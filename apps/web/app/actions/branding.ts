'use server';
import { db } from '@/lib/db/client';
import { requireAgency } from '@/lib/auth/ctx';
import { revalidatePath } from 'next/cache';
import { isValidRule, type MarkupRule } from '@/lib/markup';
import { isSupportedCurrency } from '@/lib/money';

// Returns { ok, error } instead of throwing: thrown messages are hidden from the browser in production.
export async function saveAgencyBrandingAction(formData: FormData): Promise<{ ok: boolean; error?: string }> {
  const actor = await requireAgency();
  const name         = String(formData.get('name')         ?? '').trim();
  const tagline      = String(formData.get('tagline')      ?? '').trim();
  const logoUrl      = String(formData.get('logoUrl')      ?? '').trim();
  const primaryColor = String(formData.get('primaryColor') ?? '').trim();
  const accentColor  = String(formData.get('accentColor')  ?? '').trim();
  const footerText   = String(formData.get('footerText')   ?? '').trim();
  const supportEmail = String(formData.get('supportEmail') ?? '').trim();
  const supportPhone = String(formData.get('supportPhone') ?? '').trim();
  const markupPctStr = String(formData.get('markupPct')    ?? '');
  const markupPct    = markupPctStr ? parseFloat(markupPctStr) : undefined;

  if (!name) return { ok: false, error: 'Agency name is required.' };
  if (primaryColor && !/^#[0-9a-fA-F]{6}$/.test(primaryColor)) return { ok: false, error: 'Primary colour must be a hex colour like #0369A1.' };
  if (accentColor  && !/^#[0-9a-fA-F]{6}$/.test(accentColor))  return { ok: false, error: 'Accent colour must be a hex colour like #F5B324.' };

  await db.agency.update({
    where: { id: actor.agencyId },
    data: {
      name, tagline: tagline || null, logoUrl: logoUrl || null,
      primaryColor: primaryColor || null, accentColor: accentColor || null,
      footerText: footerText || null, supportEmail: supportEmail || null, supportPhone: supportPhone || null,
      ...(typeof markupPct === 'number' && !Number.isNaN(markupPct) ? { markupPct } : {}),
    },
  });
  revalidatePath('/settings');
  revalidatePath('/');
  return { ok: true };
}

export async function saveSalesSettingsAction(formData: FormData): Promise<void> {
  const actor = await requireAgency();
  const defaultPct = parseFloat(String(formData.get('markupPct') ?? '15'));
  if (isNaN(defaultPct) || defaultPct < 0 || defaultPct > 100) return;

  const types = ['FLIGHT', 'HOTEL', 'TRANSFER', 'ACTIVITY', 'VISA', 'INSURANCE'] as const;
  const overrides: Record<string, number> = {};
  for (const t of types) {
    const raw = String(formData.get(`markup_${t}`) ?? '').trim();
    if (raw === '') continue;
    const v = parseFloat(raw);
    if (!isNaN(v) && v >= 0 && v <= 100) overrides[t] = v;
  }

  // Destination / season override rules (serialized JSON from the editor)
  let rules: MarkupRule[] = [];
  const rulesRaw = String(formData.get('markupRules') ?? '').trim();
  if (rulesRaw) {
    try {
      const parsed = JSON.parse(rulesRaw);
      if (Array.isArray(parsed)) rules = parsed.filter(isValidRule);
    } catch { /* ignore malformed payload — keep rules empty */ }
  }

  const currencyRaw = String(formData.get('currency') ?? '').toUpperCase().trim();
  const currency = isSupportedCurrency(currencyRaw) ? currencyRaw : undefined;

  await db.agency.update({
    where: { id: actor.agencyId },
    data: {
      markupPct: defaultPct,
      markupConfigJson: Object.keys(overrides).length ? JSON.stringify(overrides) : null,
      markupRulesJson: rules.length ? JSON.stringify(rules) : null,
      ...(currency ? { currency } : {}),
    },
  });
  revalidatePath('/settings');
  revalidatePath('/settings/sales');
}
