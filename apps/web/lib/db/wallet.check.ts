// Self-check for statement balances and the CSV helper. Pure: no database.
// Run from apps/web: ../../node_modules/.bin/tsx lib/db/wallet.check.ts
import assert from 'node:assert';
import { withBalances, istDay } from './wallet';
import { csvEscape, csvFromRows } from '../csv';

// Newest first: today's balance 700 after +500 top-up, −1000 booking, +200 refund.
const rows = [
  { id: 'c', type: 'REFUND', amountPaise: 200n },
  { id: 'b', type: 'DEBIT', amountPaise: 1000n },
  { id: 'a', type: 'CREDIT', amountPaise: 500n },
];
const r = withBalances(rows, 700n);
assert.deepEqual(r.rows.map((x) => x.balanceAfterPaise), [700n, 500n, 1500n]);
assert.equal(r.openingPaise, 1000n, 'opening = closing minus every movement');
assert.equal(withBalances([], 42n).openingPaise, 42n, 'no rows: opening equals closing');

assert.equal(istDay('2026-11-01')?.toISOString(), '2026-10-31T18:30:00.000Z');
assert.equal(istDay('2026-11-01', true)?.toISOString(), '2026-11-01T18:29:59.999Z');
assert.equal(istDay('01-11-2026'), undefined);
assert.equal(istDay(undefined), undefined);

// CSV: formula text neutralised, numbers untouched, BOM for Excel.
assert.equal(csvEscape('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
assert.equal(csvEscape('+91 98'), "'+91 98");
assert.equal(csvEscape(-12.5), '-12.5');
assert.equal(csvEscape('Booking · Paris'), 'Booking · Paris');
assert.ok(csvFromRows(['A'], [[1]]).startsWith('﻿A'));

console.log('wallet.check: all good');
