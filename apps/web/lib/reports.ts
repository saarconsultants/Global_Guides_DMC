// Monthly sales report for an agency (pure bucketing; the query is in lib/db/reports.ts).
// Months are India-time calendar months. "Won" = ACCEPTED or BOOKED; sales value = customer price of won quotes.

const SENT = new Set(['SENT', 'VIEWED', 'ACCEPTED', 'DECLINED', 'BOOKED']);
const WON = new Set(['ACCEPTED', 'BOOKED']);
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export interface MonthRow { month: string; label: string; quotes: number; sent: number; won: number; booked: number; salesPaise: bigint }

/** "2026-11" for an instant, in India time. */
export function istMonth(d: Date): string {
  return new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 7);
}

/** The last `months` India-time months, newest first, each with its totals (empty months included). */
export function bucketByMonth(rows: Array<{ createdAt: Date; status: string; pricePaise: bigint }>, now: Date, months = 12): MonthRow[] {
  const [y, m] = istMonth(now).split('-').map(Number) as [number, number];
  const out: MonthRow[] = [];
  const index = new Map<string, MonthRow>();
  for (let i = 0; i < months; i++) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    const key = d.toISOString().slice(0, 7);
    const row: MonthRow = { month: key, label: d.toLocaleString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }), quotes: 0, sent: 0, won: 0, booked: 0, salesPaise: 0n };
    out.push(row); index.set(key, row);
  }
  for (const r of rows) {
    const row = index.get(istMonth(r.createdAt));
    if (!row) continue;
    row.quotes++;
    if (SENT.has(r.status)) row.sent++;
    if (WON.has(r.status)) { row.won++; row.salesPaise += r.pricePaise; }
    if (r.status === 'BOOKED') row.booked++;
  }
  return out;
}

/** UTC instant where the oldest month in the report starts (India midnight on the 1st). */
export function reportStart(now: Date, months = 12): Date {
  const [y, m] = istMonth(now).split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - months, 1) - IST_OFFSET_MS);
}
