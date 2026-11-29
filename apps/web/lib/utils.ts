import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatINR(paise: number | bigint): string {
  const rupees = Number(paise) / 100;
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(rupees);
}

/** A phone number as wa.me wants it: digits only, leading zeros dropped, 91 added to a 10-digit Indian mobile. */
export function waNumber(phone: string): string {
  const d = phone.replace(/\D/g, '').replace(/^0+/, '');
  return d.length === 10 ? `91${d}` : d;
}

// ── Printed dates (DESIGN.md: dates are printed, uppercase, e.g. "05 SEP 2026") ──
// Locale-independent so server and browser render identically (no "Sept").
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
// "YYYY-MM-DD", optionally with a wall-clock time but no zone ("2026-12-10T20:05", a flight's local time).
const WALL_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ][\d:.]*)?$/;
const IST_MS = 19_800_000;   // India is UTC+5:30 all year (no daylight saving)

/** Day/month/year/weekday to print. An instant (Date, ISO timestamp with Z or offset) is shown in India
 *  time, the same on the UTC server and in any browser. A "YYYY-MM-DD" string (with or without a local
 *  time) is a calendar date and never shifts. (DB date columns arrive as UTC midnight, which is the same
 *  calendar day in India.) */
function parts(d: string | Date): { day: number; m0: number; y: number; wd: number } | null {
  const wall = typeof d === 'string' ? WALL_DATE.exec(d) : null;
  if (wall) {
    const y = +wall[1]!, m0 = +wall[2]! - 1, day = +wall[3]!;
    const x = new Date(Date.UTC(y, m0, day));
    // Refuse impossible dates (2026-02-30) instead of rolling them over.
    return x.getUTCMonth() === m0 && x.getUTCDate() === day ? { day, m0, y, wd: x.getUTCDay() } : null;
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

/** Calendar maths on "YYYY-MM-DD" with no timezone shift: addDaysIso('2026-12-30', 3) = '2027-01-02'. */
export function addDaysIso(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  if (isNaN(d.getTime())) return iso;
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Whole days from one "YYYY-MM-DD" to another (negative when b is earlier). */
export function daysBetweenIso(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}
