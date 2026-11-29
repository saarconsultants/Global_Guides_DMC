// Display formatting for dates and rupees. All times are India time (Asia/Kolkata), the same on the
// server (UTC) and in any browser. Trip dates are calendar dates and never shift by time zone.
// House style (DESIGN.md): printed dates are uppercase, e.g. "05 SEP 2026". Safe in client components.

export { formatINR as formatInr } from './utils';   // paise -> "₹1,14,550" (Indian grouping, no decimals)

const TZ = 'Asia/Kolkata';
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

const istParts = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

function ist(d: Date | string | number) {
  const x = d instanceof Date ? d : new Date(d);
  if (isNaN(x.getTime())) return null;
  const p = Object.fromEntries(istParts.formatToParts(x).map((q) => [q.type, q.value]));
  return { y: +p.year!, m: +p.month!, d: +p.day!, h: +p.hour!, min: +p.minute! };
}
const dateText = (y: number, m: number, d: number) => `${String(d).padStart(2, '0')} ${MONTHS[m - 1]} ${y}`;

/** An instant as an India-time date: "05 SEP 2026". '—' when invalid. */
export function formatDateIST(d: Date | string | number): string {
  const p = ist(d);
  return p ? dateText(p.y, p.m, p.d) : '—';
}

/** An instant as India date and time: "05 SEP 2026, 3:07 PM". '—' when invalid. */
export function formatDateTimeIST(d: Date | string | number): string {
  const p = ist(d);
  if (!p) return '—';
  return `${dateText(p.y, p.m, p.d)}, ${p.h % 12 || 12}:${String(p.min).padStart(2, '0')} ${p.h < 12 ? 'AM' : 'PM'}`;
}

/**
 * A trip (calendar) date: "10 DEC 2026", no time-zone shift. Accepts "YYYY-MM-DD" (or an ISO string
 * starting with it) or a Date from a DB date column (stored as UTC midnight, so its UTC parts are read).
 */
export function formatTripDate(d: Date | string): string {
  if (typeof d === 'string') {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d);
    if (m && +m[2]! >= 1 && +m[2]! <= 12) return dateText(+m[1]!, +m[2]!, +m[3]!);
    d = new Date(d);
  }
  return isNaN(d.getTime()) ? '—' : dateText(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/** Today's date in India as "YYYY-MM-DD" (for date-input defaults and minimums). */
export function todayIST(now: Date = new Date()): string {
  const p = ist(now)!;
  return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
}

/** The hour (0-23) in India now, e.g. for "Good morning". */
export function hourIST(now: Date = new Date()): number {
  return ist(now)!.h;
}
