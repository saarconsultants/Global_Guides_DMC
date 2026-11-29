// Reads and checks the lead form (New lead dialog and Edit lead). Pure: no DB, safe to unit-check.
// Trip dates and follow-up dates are calendar dates, stored as UTC midnight (read back with formatTripDate).

import { findCity, findCityCodeByName } from '@/lib/cities';
import { MANUAL_LEAD_SOURCES } from '@/lib/labels';

export interface LeadFields {
  customerName: string;
  customerEmail: string | null;
  customerPhone: string | null;
  destinations: string;          // CSV of city codes where we know the city, else the typed name
  originCity: string | null;
  travelDate: Date | null;
  nights: number | null;
  adults: number | null;
  children: number | null;
  budgetPaise: bigint | null;
  followUpAt: Date | null;
}

type Get = (name: string) => string;
export type Parsed<T> = { ok: true; data: T } | { ok: false; error: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const clip = (s: string, n: number) => s.trim().slice(0, n);

/** "YYYY-MM-DD" -> that calendar day at UTC midnight, or null when blank. Undefined = invalid. */
export function calendarDate(s: string): Date | null | undefined {
  const t = s.trim();
  if (!t) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return undefined;
  const d = new Date(`${t}T00:00:00.000Z`);
  return isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== t ? undefined : d;
}

/** Whole number in [min, max], null when blank, undefined when invalid. */
function int(s: string, min: number, max: number): number | null | undefined {
  const t = s.trim();
  if (!t) return null;
  if (!/^\d+$/.test(t)) return undefined;
  const n = Number(t);
  return n >= min && n <= max ? n : undefined;
}

/** Rupees as typed ("1,50,000" or "150000.50") -> paise. Null when blank, undefined when invalid. */
export function rupeesToPaise(s: string): bigint | null | undefined {
  const t = s.replace(/[,\s₹]/g, '');
  if (!t) return null;
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(t)) return undefined;
  const [r, p = ''] = t.split('.');
  return BigInt(r!) * 100n + BigInt((p + '00').slice(0, 2));
}

/** "Paris, Dubai" or "PAR,DXB" -> "PAR,DXB"; unknown names are kept as typed. */
export function destinationCodes(text: string): string {
  const out = text.split(',').map((t) => t.trim()).filter(Boolean)
    .map((t) => findCity(t.toUpperCase())?.code ?? findCityCodeByName(t) ?? t.slice(0, 60));
  return [...new Set(out)].slice(0, 12).join(',');
}

/** `requireContact`: a new lead needs a phone or an email; editing an old lead that has neither is still allowed. */
export function parseLeadFields(get: Get, { requireContact = true } = {}): Parsed<LeadFields> {
  const customerName = clip(get('customerName'), 120);
  if (!customerName) return { ok: false, error: 'Enter the customer’s name.' };
  const customerEmail = clip(get('customerEmail'), 254) || null;
  if (customerEmail && !EMAIL.test(customerEmail)) return { ok: false, error: 'That email address doesn’t look right.' };
  const customerPhone = clip(get('customerPhone'), 32) || null;
  if (customerPhone && !/^\+?[\d\s()-]{6,}$/.test(customerPhone)) return { ok: false, error: 'Enter the phone number with digits only (a + and spaces are fine).' };
  if (requireContact && !customerEmail && !customerPhone) return { ok: false, error: 'Add a phone number or an email so you can reach the customer.' };

  const travelDate = calendarDate(get('travelDate'));
  if (travelDate === undefined) return { ok: false, error: 'Pick a valid travel date.' };
  const followUpAt = calendarDate(get('followUpAt'));
  if (followUpAt === undefined) return { ok: false, error: 'Pick a valid follow-up date.' };
  const nights = int(get('nights'), 1, 60);
  if (nights === undefined) return { ok: false, error: 'Nights must be a whole number from 1 to 60.' };
  const adults = int(get('adults'), 1, 50);
  if (adults === undefined) return { ok: false, error: 'Adults must be a whole number from 1 to 50.' };
  const children = int(get('children'), 0, 20);
  if (children === undefined) return { ok: false, error: 'Children must be a whole number from 0 to 20.' };
  const budgetPaise = rupeesToPaise(get('budget'));
  if (budgetPaise === undefined) return { ok: false, error: 'Enter the budget in rupees, for example 150000.' };

  return {
    ok: true,
    data: {
      customerName, customerEmail, customerPhone,
      destinations: destinationCodes(get('destinations')),
      originCity: clip(get('originCity'), 80) || null,
      travelDate, nights, adults, children, budgetPaise, followUpAt,
    },
  };
}

/** A manual lead's source; anything unknown becomes "manual". */
export function leadSource(s: string): string {
  return (MANUAL_LEAD_SOURCES as readonly string[]).includes(s) ? s : 'manual';
}

/** End of today as stored follow-up dates see it: today's India date at UTC midnight. Due = followUpAt <= this. */
export function followUpDueCutoff(todayIstYmd: string): Date {
  return new Date(`${todayIstYmd}T00:00:00.000Z`);
}

/** Lead row -> the values the edit form expects (dates as YYYY-MM-DD, budget in rupees). */
export function leadFormValues(l: {
  customerName: string; customerEmail: string | null; customerPhone: string | null; destinations: string; originCity: string | null;
  travelDate: Date | null; nights: number | null; adults: number | null; children: number | null; budgetPaise: bigint | null; followUpAt: Date | null; status: string;
}) {
  const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
  return {
    customerName: l.customerName, customerEmail: l.customerEmail, customerPhone: l.customerPhone,
    destinations: l.destinations === 'Unspecified' ? '' : l.destinations, originCity: l.originCity,
    travelDate: ymd(l.travelDate), nights: l.nights, adults: l.adults, children: l.children,
    budgetRupees: l.budgetPaise != null ? Number(l.budgetPaise) / 100 : null, followUpAt: ymd(l.followUpAt), status: l.status,
  };
}
