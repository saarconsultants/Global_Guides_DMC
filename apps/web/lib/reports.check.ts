// Self-check for the monthly sales report. Run: cd apps/web && ../../node_modules/.bin/tsx lib/reports.check.ts
import assert from 'node:assert';
import { bucketByMonth, istMonth, reportStart } from './reports';

// 31 Oct 2026 20:00 UTC is 1 Nov 2026 01:30 in India: counts in November.
assert.equal(istMonth(new Date('2026-10-31T20:00:00Z')), '2026-11');
assert.equal(istMonth(new Date('2026-10-31T18:00:00Z')), '2026-10');

const now = new Date('2026-11-29T10:00:00Z');
const rows = [
  { createdAt: new Date('2026-11-02T05:00:00Z'), status: 'BOOKED', pricePaise: 1_00_000_00n },
  { createdAt: new Date('2026-11-10T05:00:00Z'), status: 'ACCEPTED', pricePaise: 50_000_00n },
  { createdAt: new Date('2026-11-12T05:00:00Z'), status: 'DRAFT', pricePaise: 9_99_999_00n },
  { createdAt: new Date('2026-10-31T20:00:00Z'), status: 'SENT', pricePaise: 10_000_00n },  // November in India
  { createdAt: new Date('2026-01-15T05:00:00Z'), status: 'DECLINED', pricePaise: 10_000_00n },
  { createdAt: new Date('2025-11-15T05:00:00Z'), status: 'BOOKED', pricePaise: 10_000_00n }, // 13 months back: outside
];
const out = bucketByMonth(rows, now, 12);
assert.equal(out.length, 12);
assert.equal(out[0]!.month, '2026-11');
assert.equal(out[11]!.month, '2025-12');
assert.deepEqual({ q: out[0]!.quotes, s: out[0]!.sent, w: out[0]!.won, b: out[0]!.booked, v: out[0]!.salesPaise }, { q: 4, s: 3, w: 2, b: 1, v: 1_50_000_00n });
assert.equal(out.find((r) => r.month === '2026-01')!.sent, 1);
assert.equal(out.find((r) => r.month === '2026-01')!.won, 0);
assert.equal(out.reduce((n, r) => n + r.quotes, 0), 5);
assert.equal(out[0]!.label, 'Nov 2026');
// Report starts at India midnight on 1 Dec 2025.
assert.equal(reportStart(now, 12).toISOString(), '2025-11-30T18:30:00.000Z');

console.log('reports: all checks passed');
