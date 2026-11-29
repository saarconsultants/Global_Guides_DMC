import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatINR(paise: number | bigint): string {
  const rupees = Number(paise) / 100;
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(rupees);
}

// ── Printed dates (DESIGN.md: dates are printed, uppercase, e.g. "05 SEP 2026") ──
// Locale-independent so server and browser render identically (no "Sept").
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const BARE_DATE = /^\d{4}-\d{2}-\d{2}$/;
const IST_MS = 19_800_000;   // India is UTC+5:30 all year (no daylight saving)

/** Day/month/year/weekday to print. An instant (Date, ISO timestamp) is shown in India time, the same
 *  on the UTC server and in any browser. A bare "YYYY-MM-DD" is a calendar date and never shifts.
 *  (DB date columns arrive as UTC midnight, which is the same calendar day in India.) */
function parts(d: string | Date): { day: number; m0: number; y: number; wd: number } | null {
  if (typeof d === 'string' && BARE_DATE.test(d)) {
    const x = new Date(`${d}T00:00:00`);
    return isNaN(x.getTime()) ? null : { day: x.getDate(), m0: x.getMonth(), y: x.getFullYear(), wd: x.getDay() };
  }
  const t = (d instanceof Date ? d : new Date(d)).getTime();
  if (isNaN(t)) return null;
  const x = new Date(t + IST_MS);
  return { day: x.getUTCDate(), m0: x.getUTCMonth(), y: x.getUTCFullYear(), wd: x.getUTCDay() };
}
const dm = (p: { day: number; m0: number }) => `${String(p.day).padStart(2, '0')} ${MONTHS[p.m0]}`;

/** "05 SEP 2026" */
export function formatDateShort(d: string | Date): string {
  const p = parts(d);
  return p ? `${dm(p)} ${p.y}` : '—';
}
/** "05 SEP" — when the year is obvious from context. */
export function formatDayMonth(d: string | Date): string {
  const p = parts(d);
  return p ? dm(p) : '—';
}
/** "SUN 03 JAN" — day headers. */
export function formatWeekdayDate(d: string | Date): string {
  const p = parts(d);
  return p ? `${WEEKDAYS[p.wd]} ${dm(p)}` : '—';
}
/** "10 DEC → 13 DEC 2026" (year shown once when shared). */
export function formatDateRange(a: string | Date, b: string | Date): string {
  const x = parts(a), y = parts(b);
  if (!x || !y) return '—';
  return x.y === y.y ? `${dm(x)} → ${dm(y)} ${y.y}` : `${dm(x)} ${x.y} → ${dm(y)} ${y.y}`;
}
/** "14:05" — India time of an instant. */
export function formatTimeIST(d: string | Date): string {
  const t = (d instanceof Date ? d : new Date(d)).getTime();
  if (isNaN(t)) return '';
  const x = new Date(t + IST_MS);
  return `${String(x.getUTCHours()).padStart(2, '0')}:${String(x.getUTCMinutes()).padStart(2, '0')}`;
}

/** Opens the native calendar for a date input styled as invisible over a printed
 *  date. Without this Chrome only focuses the field and the picker never shows. */
export function openDatePicker(e: { currentTarget: HTMLInputElement }) {
  try { e.currentTarget.showPicker?.(); } catch { /* unsupported or not a user gesture */ }
}
