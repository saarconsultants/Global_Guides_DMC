// Self-check for the calendar helpers: ../../node_modules/.bin/tsx lib/utils.check.ts
import assert from 'node:assert/strict';
import { addDaysIso, daysBetweenIso } from './utils';
import { todayIST } from './format';

assert.equal(addDaysIso('2026-12-30', 3), '2027-01-02');
assert.equal(addDaysIso('2028-02-28', 1), '2028-02-29');
assert.equal(addDaysIso('2026-03-01', -1), '2026-02-28');
assert.equal(addDaysIso('not a date', 2), 'not a date');
assert.equal(daysBetweenIso('2026-12-30', '2027-01-02'), 3);
assert.equal(daysBetweenIso('2027-01-02', '2026-12-30'), -3);
// India date, not UTC: 20:00 UTC on 31 Dec is already 1 Jan in India.
assert.equal(todayIST(new Date('2026-12-31T20:00:00Z')), '2027-01-01');
assert.equal(todayIST(new Date('2026-12-31T18:00:00Z')), '2026-12-31');
console.log('utils.check: ok');
