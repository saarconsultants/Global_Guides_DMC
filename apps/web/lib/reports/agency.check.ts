// Self-check for the report maths: ../../node_modules/.bin/tsx lib/reports/agency.check.ts
import assert from 'node:assert/strict';
import { aggregateReport, lastMonths, monthKey, monthLabel, reportMonths, type ReportProposal, type ReportBooking } from './agency';

assert.deepEqual(lastMonths(3, new Date('2026-01-15T06:00:00Z')), ['2025-11', '2025-12', '2026-01']);
assert.equal(lastMonths(12, new Date('2026-11-29T06:00:00Z')).length, 12);
// 31 Oct 20:00 UTC is already 1 Nov in India.
assert.equal(monthKey(new Date('2026-10-31T20:00:00Z')), '2026-11');
assert.equal(monthLabel('2026-11'), 'Nov 2026');
assert.equal(reportMonths('6'), 6);
assert.equal(reportMonths('99'), 12);

const at = (s: string) => new Date(s);
const P = (o: Partial<ReportProposal>): ReportProposal => ({ id: 'p', code: 'GG', status: 'DRAFT', ownerUserId: 'u1', createdAt: at('2026-11-02T06:00:00Z'), sentAt: null, lastViewedAt: null, acceptedAt: null, hasBooking: false, ...o });
const B = (o: Partial<ReportBooking>): ReportBooking => ({ bookedAt: at('2026-11-05T06:00:00Z'), pricePaise: 100_000n, netCostPaise: 80_000n, markupPaise: 20_000n, ownerUserId: 'u1', cities: ['Paris'], ...o });

const r = aggregateReport({
  months: ['2026-10', '2026-11'],
  staff: [{ id: 'u1', name: 'Asha' }, { id: 'u2', name: 'Ravi' }],
  proposals: [
    P({}),                                                                  // draft
    P({ status: 'SENT', sentAt: at('2026-11-03T06:00:00Z') }),
    P({ status: 'VIEWED', lastViewedAt: at('2026-11-04T06:00:00Z') }),     // viewed counts as sent
    P({ status: 'BOOKED', acceptedAt: at('2026-11-04T06:00:00Z'), hasBooking: true, lastViewedAt: at('2026-11-04T06:00:00Z') }),
    P({ status: 'SUPERSEDED', ownerUserId: 'u2' }),                         // replaced: left out
    P({ status: 'ACCEPTED', ownerUserId: 'gone', acceptedAt: at('2026-11-04T06:00:00Z'), sentAt: at('2026-11-03T06:00:00Z') }),
  ],
  bookings: [
    B({}),
    B({ bookedAt: at('2026-10-10T06:00:00Z'), cities: ['Paris', 'Zurich', 'Paris'], ownerUserId: 'u2', pricePaise: 300_000n, markupPaise: 50_000n, netCostPaise: 250_000n }),
    B({ bookedAt: at('2026-08-01T06:00:00Z') }),                             // outside the months: no month row
  ],
});

assert.deepEqual(r.byMonth.map((m) => [m.key, m.bookings, m.salesPaise]), [['2026-10', 1, 300_000n], ['2026-11', 1, 100_000n]]);
assert.equal(r.total.salesPaise, 400_000n);
assert.equal(r.total.marginPaise, 70_000n);
const paris = r.byDestination.find((d) => d.key === 'Paris')!;
assert.equal(paris.bookings, 3, 'a city repeated in one trip counts once; the August booking is in the loaded rows');
assert.equal(r.byDestination.find((d) => d.key === 'Zurich')!.salesPaise, 300_000n);

assert.deepEqual(r.funnel.map((f) => f.count), [5, 4, 2, 2, 1]);
assert.equal(r.funnel[1]!.pctOfCreated, 80);

const asha = r.byStaff.find((s) => s.userId === 'u1')!;
assert.deepEqual([asha.quotes, asha.sent, asha.won, asha.bookings, asha.winPct], [4, 3, 1, 2, 33]);
const ravi = r.byStaff.find((s) => s.userId === 'u2')!;
assert.deepEqual([ravi.quotes, ravi.bookings, ravi.salesPaise], [0, 1, 300_000n]);
assert.equal(r.byStaff.find((s) => s.userId === 'removed')!.name, 'Former team member');
assert.equal(r.byStaff[0]!.userId, 'u2', 'highest sales first');

const empty = aggregateReport({ months: ['2026-11'], staff: [], proposals: [], bookings: [] });
assert.equal(empty.funnel[0]!.pctOfCreated, 0);
assert.equal(empty.byMonth[0]!.bookings, 0);
console.log('report checks passed');
