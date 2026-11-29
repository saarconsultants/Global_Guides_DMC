// Parses the Settings › Business & tax form into Agency columns. Pure (no DB), so it has a self-check:
//   cd apps/web && ../../node_modules/.bin/tsx lib/settings/business.check.ts
// Empty text fields save as null: documents print only the fields that are filled in.

export interface BusinessData {
  legalName: string | null; gstin: string | null; pan: string | null; address: string | null; stateCode: string | null;
  emergencyPhone: string | null; website: string | null;
  gstPct: number; gstBasis: 'TOTAL' | 'MARKUP'; tcsPct: number; showTaxBreakdown: boolean; invoicePrefix: string | null;
  termsText: string | null; cancellationText: string | null; paymentTermsText: string | null;
}

type Get = (key: string) => FormDataEntryValue | null;
export type BusinessResult = { ok: true; data: BusinessData } | { ok: false; error: string };

// 2-digit state code, 5 letters + 4 digits + 1 letter (the PAN), entity number, 'Z', check character.
export const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

const text = (get: Get, k: string, max: number): string | null => {
  const v = String(get(k) ?? '').replace(/\r\n/g, '\n').trim();
  return v ? v.slice(0, max) : null;
};
/** A percentage field: empty = 0 (off). Returns NaN when out of range. */
const rate = (get: Get, k: string, max: number): number => {
  const raw = String(get(k) ?? '').trim();
  if (raw === '') return 0;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n * 100) / 100 : NaN;
};

export function parseBusinessForm(get: Get): BusinessResult {
  const gstin = text(get, 'gstin', 20)?.toUpperCase().replace(/\s/g, '') || null;
  if (gstin && !GSTIN_RE.test(gstin)) return { ok: false, error: 'That GSTIN doesn’t look right. It has 15 characters, like 27ABCDE1234F1Z5.' };
  const pan = text(get, 'pan', 12)?.toUpperCase().replace(/\s/g, '') || null;
  if (pan && !PAN_RE.test(pan)) return { ok: false, error: 'That PAN doesn’t look right. It has 10 characters, like ABCDE1234F.' };
  if (gstin && pan && gstin.slice(2, 12) !== pan) return { ok: false, error: 'The PAN doesn’t match the one inside your GSTIN (characters 3 to 12).' };

  let stateCode = text(get, 'stateCode', 2);
  if (stateCode && !/^[0-9]{2}$/.test(stateCode)) return { ok: false, error: 'The GST state code is 2 digits, like 27 for Maharashtra.' };
  if (gstin && stateCode && gstin.slice(0, 2) !== stateCode) return { ok: false, error: 'The state code doesn’t match the first 2 digits of your GSTIN.' };
  if (gstin && !stateCode) stateCode = gstin.slice(0, 2);

  let website = text(get, 'website', 200);
  if (website) {
    if (!/^https?:\/\//i.test(website)) website = `https://${website}`;
    try { const u = new URL(website); if (!u.hostname.includes('.')) throw new Error(); } catch { return { ok: false, error: 'Enter your website like www.youragency.com, or leave it empty.' }; }
  }

  const gstPct = rate(get, 'gstPct', 28);
  if (Number.isNaN(gstPct)) return { ok: false, error: 'GST rate must be between 0 and 28%.' };
  const tcsPct = rate(get, 'tcsPct', 20);
  if (Number.isNaN(tcsPct)) return { ok: false, error: 'TCS rate must be between 0 and 20%.' };
  const basis = String(get('gstBasis') ?? 'TOTAL');
  if (basis !== 'TOTAL' && basis !== 'MARKUP') return { ok: false, error: 'Choose what GST is charged on.' };

  const invoicePrefix = text(get, 'invoicePrefix', 12)?.toUpperCase() || null;
  if (invoicePrefix && !/^[A-Z0-9][A-Z0-9/-]*$/.test(invoicePrefix)) return { ok: false, error: 'The invoice prefix can use letters, numbers, - and / only (up to 12).' };

  const phone = text(get, 'emergencyPhone', 30);
  if (phone && !/^[+0-9 ()-]{6,30}$/.test(phone)) return { ok: false, error: 'Enter the emergency phone with digits only (and +, spaces or dashes).' };

  return {
    ok: true,
    data: {
      legalName: text(get, 'legalName', 160), gstin, pan, address: text(get, 'address', 500), stateCode,
      emergencyPhone: phone, website,
      gstPct, gstBasis: basis, tcsPct, showTaxBreakdown: get('showTaxBreakdown') === 'on', invoicePrefix,
      termsText: text(get, 'termsText', 5000), cancellationText: text(get, 'cancellationText', 5000), paymentTermsText: text(get, 'paymentTermsText', 5000),
    },
  };
}
