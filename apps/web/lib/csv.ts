// Tiny CSV builder for Excel downloads. Quotes only when needed.

export function csvEscape(v: unknown): string {
  if (v === null || v === undefined) return '';
  let s = String(v);
  // A text cell starting with = + - @ (or tab/CR) would run as a formula in Excel. Numbers stay numbers.
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function csvRow(cells: unknown[]): string {
  return cells.map(csvEscape).join(',');
}

/** The leading byte-order mark makes Excel read the file as UTF-8 (₹ and accented names stay readable). */
export function csvFromRows(headers: string[], rows: unknown[][]): string {
  return '﻿' + [csvRow(headers), ...rows.map(csvRow)].join('\n');
}
