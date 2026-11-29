// Self-check for the lead form parser: ../../node_modules/.bin/tsx lib/leads/form.check.ts
import assert from 'node:assert/strict';
import { calendarDate, rupeesToPaise, destinationCodes, parseLeadFields, leadSource, followUpDueCutoff } from './form';
import { waNumber } from '../utils';
import { todayIST } from '../format';
import { leadFilter } from './filter';
import { csvEscape } from '../csv';

const form = (o: Record<string, string>) => (k: string) => o[k] ?? '';

assert.equal(calendarDate(''), null);
assert.equal(calendarDate('2026-02-30'), undefined);
assert.equal(calendarDate('12/10/2026'), undefined);
assert.equal(calendarDate('2026-12-10')!.toISOString(), '2026-12-10T00:00:00.000Z');

assert.equal(rupeesToPaise(''), null);
assert.equal(rupeesToPaise('1,50,000'), 15_000_000n);
assert.equal(rupeesToPaise('₹ 99.5'), 9_950n);
assert.equal(rupeesToPaise('-5'), undefined);
assert.equal(rupeesToPaise('1.234'), undefined);

assert.equal(destinationCodes('Paris, dxb, Atlantis'), 'PAR,DXB,Atlantis');
assert.equal(destinationCodes(' , '), '');

assert.equal(parseLeadFields(form({})).ok, false);
assert.equal(parseLeadFields(form({ customerName: 'Asha' })).ok, false, 'needs phone or email');
assert.equal(parseLeadFields(form({ customerName: 'Asha' }), { requireContact: false }).ok, true, 'editing an old lead without contact details');
assert.equal(parseLeadFields(form({ customerName: 'Asha', customerEmail: 'nope' })).ok, false);
assert.equal(parseLeadFields(form({ customerName: 'Asha', customerPhone: '98765 43210', nights: '0' })).ok, false);
assert.equal(parseLeadFields(form({ customerName: 'Asha', customerPhone: '98765 43210', adults: '2.5' })).ok, false);
const ok = parseLeadFields(form({ customerName: ' Asha Rao ', customerPhone: '98765 43210', destinations: 'Bali', nights: '5', adults: '2', children: '1', budget: '2,00,000', followUpAt: '2026-12-01', travelDate: '2027-01-10' }));
assert.ok(ok.ok);
if (ok.ok) {
  assert.equal(ok.data.customerName, 'Asha Rao');
  assert.equal(ok.data.destinations, 'DPS');
  assert.equal(ok.data.budgetPaise, 20_000_000n);
  assert.equal(ok.data.children, 1);
  assert.equal(ok.data.customerEmail, null);
  assert.equal(ok.data.followUpAt!.toISOString(), '2026-12-01T00:00:00.000Z');
}

assert.equal(leadSource('phone'), 'phone');
assert.equal(leadSource('widget'), 'manual', 'agents cannot fake a website lead');

// A follow-up set for "today" in India is due; tomorrow's is not.
const cut = followUpDueCutoff('2026-12-01');
assert.ok(calendarDate('2026-12-01')! <= cut);
assert.ok(!(calendarDate('2026-12-02')! <= cut));
// 00:30 IST on 2 Dec is still 1 Dec in UTC: todayIST must say 2 Dec.
assert.equal(todayIST(new Date('2026-12-01T19:00:00Z')), '2026-12-02');

assert.equal(waNumber('98765 43210'), '919876543210');
assert.equal(waNumber('09876543210'), '919876543210');
assert.equal(waNumber('+44 20 7946 0958'), '442079460958');

// Created-date filter uses India days: 10 Dec runs from 18:30 UTC on 9 Dec.
const lf = leadFilter({ from: '2026-12-10', to: '2026-12-10' }, 'u1');
assert.equal(lf.from!.toISOString(), '2026-12-09T18:30:00.000Z');
assert.equal(lf.to!.toISOString(), '2026-12-10T18:29:59.999Z');
assert.equal(leadFilter({ from: 'nope' }, 'u1').from, undefined);
assert.equal(leadFilter({ mine: '1' }, 'u1').assigneeId, 'u1');

// CSV: text that a spreadsheet would run as a formula is neutralised; numbers and amounts are kept.
assert.equal(csvEscape('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
assert.equal(csvEscape('@SUM(A1)'), `'@SUM(A1)`);
assert.equal(csvEscape('-1234.50'), '-1234.50');
assert.equal(csvEscape(-5), '-5');
assert.equal(csvEscape('Asha Rao'), 'Asha Rao');

console.log('lead form checks passed');
