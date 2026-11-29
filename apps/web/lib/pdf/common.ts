// Pure helpers shared by the proposal, voucher, flyer and invoice PDFs (no DB, no react-pdf).
// Self-check: ../../node_modules/.bin/tsx lib/pdf/common.check.ts

import { findCity } from '@/lib/cities';
import { isLiveHotelId } from '@/lib/hotels/supplier';
import { parseMarkupRules, resolveTripMarkupPct } from '@/lib/markup';
import type { Activity, Hotel, Transfer } from '@/lib/itinerary/types';

export const INK = '#10182B';

const HEX = /^#([0-9a-fA-F]{6})$/;

/** WCAG relative luminance of a #rrggbb colour (0 black … 1 white); null for anything else. */
export function luminance(hex: string): number | null {
  const m = HEX.exec(hex);
  if (!m) return null;
  const n = parseInt(m[1]!, 16);
  const lin = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
}

/** Readable text colour (white or ink) on a brand-colour background. */
export function onColor(hex: string): string {
  const l = luminance(hex);
  if (l === null) return INK;
  // White wins when it contrasts better than ink does.
  return (1.05 / (l + 0.05)) >= ((l + 0.05) / (luminance(INK)! + 0.05)) ? '#FFFFFF' : INK;
}

/** The brand colour when it is dark enough to read as text on white (about 4.5:1), else ink. */
export function inkFor(hex: string): string {
  const l = luminance(hex);
  return l !== null && l <= 0.18 ? hex : INK;
}

/** react-pdf cannot draw SVG; only raster files and data URLs. */
export function isRasterLogo(url?: string | null): boolean {
  if (!url) return false;
  return /\.(png|jpe?g)(\?|$)/i.test(url) || /^data:image\/(png|jpe?g)/i.test(url);
}

/** The built-in PDF fonts have no rupee sign or arrows (WinAnsi). Everything else is left alone. */
export function pdfText(s: string): string {
  return s.replace(/₹\s?/g, 'INR ').replace(/\s*[→➜⟶]\s*/g, ' to ');
}

/** ASCII file name for Content-Disposition, e.g. pdfFileName('Voucher', 'Rohit Mehra', 'GG-91004') → "Voucher-Rohit-Mehra-GG-91004.pdf". */
export function pdfFileName(...parts: Array<string | null | undefined>): string {
  const clean = parts
    .map((p) => (p ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60))
    .filter(Boolean);
  return `${clean.join('-') || 'document'}.pdf`;
}

const TITLES = /^(mr|mrs|ms|miss|mstr|master|dr|shri|smt|kumari|prof)\.?\s+/i;
const PLACEHOLDER = /^unknown( customer)?$/i;

/** A name fit for print: '' for the "Unknown customer" placeholder or text the PDF fonts cannot draw. */
export function printableName(name?: string | null): string {
  const n = (name ?? '').trim().replace(/\s+/g, ' ');
  if (!n || PLACEHOLDER.test(n)) return '';
  // Helvetica/Archivo carry Latin only; Devanagari etc. would print as boxes or garbage.
  return /^[\p{Script=Latin}\p{M}' .,&()-]+$/u.test(n) ? n : '';
}

/** First name for the cover headline ("Rohit's 8 day trip"): titles stripped, '' when unusable. */
export function coverFirstName(name?: string | null): string {
  const n = printableName(name).replace(TITLES, '');
  const first = n.split(' ')[0] ?? '';
  return /^[\p{Script=Latin}\p{M}'-]{2,}$/u.test(first) ? first : '';
}

const VEHICLE: Record<string, string> = { PRIVATE_PREMIUM: 'Private premium car', PRIVATE: 'Private car', SHARED: 'Shared shuttle' };
const KIND: Record<string, string> = { arrival: 'Airport pickup', departure: 'Airport drop', 'inter-city': 'City to city', rental: 'Car with driver' };
export const vehicleLabel = (v?: string) => (v ? VEHICLE[v] ?? sentence(v) : '');
export const transferKindLabel = (k?: string) => (k ? KIND[k] ?? sentence(k) : '');
export const cabinLabel = (c?: string) => (c ? sentence(c) : '');
function sentence(s: string) {
  const w = s.replace(/[_-]+/g, ' ').trim().toLowerCase();
  return w.charAt(0).toUpperCase() + w.slice(1);
}

/** Lines priced from sample rates (not a live supplier): labelled "Indicative price", never bookable. */
export const indicative = {
  hotel: (h: Pick<Hotel, 'id'>) => !isLiveHotelId(h.id),
  transfer: (t: Pick<Transfer, 'id'>) => !/^LMR?-/.test(t.id),
  activity: (a: Pick<Activity, 'id'>) => !a.id.startsWith('LMA-'),
};

/** TCS applies to overseas packages. A city we cannot place counts as overseas (the platform sells abroad). */
export function isOverseasTrip(cityCodes: string[]): boolean {
  return cityCodes.some((c) => (findCity(c)?.countryCode ?? 'XX') !== 'IN');
}

/** "INV-" + zero-padded sequence, e.g. invoiceNumber('GGD/26-27/', 7) → "GGD/26-27/0007". */
export function invoiceNumber(prefix: string | null | undefined, seq: number): string {
  const p = (prefix ?? '').trim() || 'INV-';
  return `${p}${String(seq).padStart(4, '0')}`;
}

/** CGST+SGST when buyer and seller are in the same state, IGST otherwise (state = first two GSTIN digits). */
export function gstSplit(gstPaise: number, sellerState?: string | null, buyerState?: string | null): { cgst: number; sgst: number; igst: number } {
  const same = !!sellerState && (!buyerState || buyerState === sellerState);
  if (!same) return { cgst: 0, sgst: 0, igst: gstPaise };
  const cgst = Math.floor(gstPaise / 2);
  return { cgst, sgst: gstPaise - cgst, igst: 0 };
}

/** Quote expiry: the stored validUntil, else createdAt + the agency's validity days (legacy rows). */
export function quoteValidUntil(p: { validUntil?: Date | null; createdAt: Date }, validityDays: number): Date {
  return p.validUntil ?? new Date(p.createdAt.getTime() + Math.max(1, validityDays || 7) * 864e5);
}

/** Flyer "From" price: the template's per-person starting price plus the agency markup
 *  (destination/season rule, else the agency default; same integer basis-point math as quotes). */
export function flyerPricePaise(startingPricePaise: bigint | number, agency: { markupPct?: number | null; markupRulesJson?: string | null }, destinationCodes: string[]): number {
  const net = BigInt(startingPricePaise);
  if (net <= 0n) return 0;
  const pct = resolveTripMarkupPct(agency.markupPct ?? 15, { rules: parseMarkupRules(agency.markupRulesJson), destinationCodes }).pct;
  return Number(net + (net * BigInt(Math.round(pct * 100))) / 10000n);
}
