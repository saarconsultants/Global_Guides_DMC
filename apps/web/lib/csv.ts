// Tiny CSV builder for Excel downloads. Quotes only when needed.

export function csvEscape(v: unknown): string {
  if (v === null || v === undefined) return '';
  let s = String(v);
  // Text starting with = + @ (or - not followed by a number) runs as a formula in Excel/Sheets; customer
  // names arrive from the public widget, so neutralise it. Numbers and "-123.45" amounts stay as they are.
  if (typeof v === 'string' && /^([=+@\t\r]|-(?![\d.]))/.test(s)) s = `'${s}`;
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
