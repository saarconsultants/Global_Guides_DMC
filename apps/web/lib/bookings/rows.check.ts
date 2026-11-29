// Self-check: supplierRows leaves net money out for roles without cost.view.
// Run from apps/web: ../../node_modules/.bin/tsx lib/bookings/rows.check.ts
import assert from 'node:assert';
import { supplierRows } from './rows';

const json = JSON.stringify([{
  supplier: 'UNIFYSTAYS', status: 'CANCELLED', hotelName: 'H', cityName: 'Dubai', checkIn: '2027-01-02', checkOut: '2027-01-04', netPaise: 4200000,
  chargedPaise: 4200000, cancellationPolicies: [{ from: '2027-01-02T00:00:00', amountPaise: 4200000 }], cancellation: { at: '2026-11-29T10:00:00Z', feePaise: 0, refundPaise: 4200000 },
}]);
const full = supplierRows(json, { detail: true })[0]!;
assert.equal(full.netPaise, 4200000);
assert.equal(full.chargedPaise, 4200000);
assert.match(full.terms![0]!, /cancellation fee ₹42,000/);
const hidden = supplierRows(json, { detail: true, money: false })[0]!;
assert.equal(hidden.netPaise, 0);
assert.equal(hidden.chargedPaise, undefined);
assert.deepEqual(hidden.cancellation, { at: '2026-11-29T10:00:00Z', feePaise: 0, refundPaise: 0 });
assert.match(hidden.terms![0]!, /cancellation charges apply/);
assert.ok(!JSON.stringify(hidden).includes('42'), 'no net amount left in the row');
console.log('rows.check: ok');
