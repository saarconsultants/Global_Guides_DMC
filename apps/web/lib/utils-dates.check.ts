// Self-check for the printed-date helpers: instants print in India time, calendar dates never shift.
// Run: cd apps/web && ../../node_modules/.bin/tsx lib/utils-dates.check.ts   (try with TZ=America/Los_Angeles too)
import assert from 'node:assert/strict';
import { formatDateShort, formatDayMonth, formatWeekdayDate, formatDateRange, formatTimeIST } from './utils';

// 20:00 UTC on 4 Sep is 01:30 on 5 Sep in India.
const late = new Date('2026-09-04T20:00:00Z');
assert.equal(formatDateShort(late), '05 SEP 2026');
assert.equal(formatDateShort(late.toISOString()), '05 SEP 2026');
assert.equal(formatDayMonth(late), '05 SEP');
assert.equal(formatWeekdayDate(late), 'SAT 05 SEP');
assert.equal(formatTimeIST(late), '01:30');
// Before 05:30 IST the UTC date is the previous day; the India date wins.
assert.equal(formatDateShort(new Date('2026-12-31T18:29:00Z')), '31 DEC 2026');
assert.equal(formatDateShort(new Date('2026-12-31T18:30:00Z')), '01 JAN 2027');

// Calendar dates: bare strings and DB date columns (UTC midnight) stay on their day.
assert.equal(formatDateShort('2026-12-10'), '10 DEC 2026');
assert.equal(formatWeekdayDate('2027-01-03'), 'SUN 03 JAN');
assert.equal(formatDateShort(new Date('2026-12-10')), '10 DEC 2026');
assert.equal(formatDateRange('2026-12-10', '2026-12-13'), '10 DEC → 13 DEC 2026');
assert.equal(formatDateRange('2026-12-30', '2027-01-02'), '30 DEC 2026 → 02 JAN 2027');

// A flight's local wall-clock time (no zone) keeps its own day, even late in the evening.
assert.equal(formatDayMonth('2026-12-10T20:05'), '10 DEC');
assert.equal(formatWeekdayDate('2027-01-03T23:30:00'), 'SUN 03 JAN');
// An ISO instant with a zone is still shown in India time.
assert.equal(formatDayMonth('2026-12-10T20:05:00Z'), '11 DEC');

// Bad input never throws.
assert.equal(formatDateShort('2026-02-30'), '—');
assert.equal(formatDateShort('nope'), '—');
assert.equal(formatDateRange('nope', '2026-01-01'), '—');
assert.equal(formatTimeIST('nope'), '');

console.log('utils-dates.check: ok');
