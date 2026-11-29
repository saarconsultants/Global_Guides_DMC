// Tiny CSV builder for Excel downloads. Quotes only when needed.

export function csvEscape(v: unknown): string {
  if (v === null || v === undefined) return '';
  let s = String(v);
  // Text starting like a formula is shown as text, not run, when opened in a spreadsheet. Numbers stay numbers.
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function csvRow(cells: unknown[]): string {
  return cells.map(csvEscape).join(',');
}

/** With a byte-order mark, so Excel reads "·" and "→" as UTF-8. */
export function csvFromRows(headers: string[], rows: unknown[][]): string {
  return '﻿' + [csvRow(headers), ...rows.map(csvRow)].join('\n');
}
