// Self-check for platform commission maths. Run: cd apps/web && ../../node_modules/.bin/tsx lib/admin/commission-math.check.ts
import assert from 'node:assert';
import { commissionLines, percentOf, pickRule, revenueFilter, type RuleLike, type ProductNets } from './commission-math';

const rule = (o: Partial<RuleLike> & Pick<RuleLike, 'productType'>): RuleLike => ({ id: Math.random().toString(36), agencyId: null, percent: null, flatPaise: null, appliesTo: 'NET', active: true, ...o });
const nets = (o: Partial<ProductNets> = {}): ProductNets => ({ FLIGHT: 0n, HOTEL: 0n, TRANSFER: 0n, ACTIVITY: 0n, VISA: 0n, INSURANCE: 0n, ...o });
// Trip: hotel 80,000 + transfer 20,000 = 1,00,000 net; markup 15,000; selling 1,15,000.
const trip = { netPaise: 1_00_000_00n, markupPaise: 15_000_00n, sellPaise: 1_15_000_00n };
const n = nets({ HOTEL: 80_000_00n, TRANSFER: 20_000_00n });

// percentOf rounds half up to the paisa, 3-decimal percent.
assert.equal(percentOf(1000n, 5), 50n);
assert.equal(percentOf(999n, 5), 50n);   // 49.95 -> 50
assert.equal(percentOf(10_000n, 2.125), 213n);  // 212.5 -> 213
assert.equal(percentOf(10_000n, 0), 0n);
assert.equal(percentOf(0n, 10), 0n);

// appliesTo is honoured for a product rule.
const hotelNet = commissionLines([rule({ productType: 'HOTEL', percent: 5, appliesTo: 'NET' })], 'a1', n, trip);
assert.deepEqual(hotelNet.map((l) => [l.productType, l.basisPaise, l.amountPaise]), [['HOTEL', 80_000_00n, 4_000_00n]]);
const hotelTotal = commissionLines([rule({ productType: 'HOTEL', percent: 5, appliesTo: 'TOTAL' })], 'a1', n, trip);
assert.equal(hotelTotal[0]!.basisPaise, 92_000_00n);           // 80% of 1,15,000
const hotelMarkup = commissionLines([rule({ productType: 'HOTEL', percent: 10, appliesTo: 'MARKUP' })], 'a1', n, trip);
assert.equal(hotelMarkup[0]!.basisPaise, 12_000_00n);          // 80% of 15,000
assert.equal(hotelMarkup[0]!.amountPaise, 1_200_00n);

// A flat fee is not charged on a product the trip does not contain.
assert.equal(commissionLines([rule({ productType: 'FLIGHT', flatPaise: 500_00n })], 'a1', n, trip).length, 0);
// Flights include the return leg (the caller passes the full flight net).
const fl = commissionLines([rule({ productType: 'FLIGHT', percent: 1 })], 'a1', nets({ FLIGHT: 70_000_00n }), { netPaise: 70_000_00n, markupPaise: 0n, sellPaise: 70_000_00n });
assert.equal(fl[0]!.amountPaise, 700_00n);

// Whole-invoice rule replaces the per-product rules.
const both = commissionLines([rule({ productType: 'HOTEL', percent: 5 }), rule({ productType: 'INVOICE_TOTAL', percent: 2, appliesTo: 'TOTAL' })], 'a1', n, trip);
assert.deepEqual(both.map((l) => [l.productType, l.amountPaise]), [['INVOICE_TOTAL', 2_300_00n]]);
const invNet = commissionLines([rule({ productType: 'INVOICE_TOTAL', percent: 2, appliesTo: 'NET' })], 'a1', n, trip);
assert.equal(invNet[0]!.basisPaise, 1_00_000_00n);

// Agency rule beats platform rule; newest duplicate wins; inactive ignored.
const old = new Date('2026-01-01'), recent = new Date('2026-06-01');
const rules = [
  rule({ productType: 'HOTEL', percent: 5 }),
  rule({ productType: 'HOTEL', percent: 7, agencyId: 'a1', createdAt: old }),
  rule({ productType: 'HOTEL', percent: 8, agencyId: 'a1', createdAt: recent }),
  rule({ productType: 'HOTEL', percent: 99, agencyId: 'a1', createdAt: new Date('2027-01-01'), active: false }),
];
assert.equal(pickRule(rules, 'a1', 'HOTEL')!.percent, 8);
assert.equal(pickRule(rules, 'other', 'HOTEL')!.percent, 5);
// An older rule edited later beats a newer untouched duplicate (the edit is the admin's latest intent).
assert.equal(pickRule([rule({ productType: 'FLIGHT', percent: 1, createdAt: recent }), rule({ productType: 'FLIGHT', percent: 2, createdAt: old, updatedAt: new Date('2026-07-01') })], 'a1', 'FLIGHT')!.percent, 2);
// Another agency's rule never applies.
assert.equal(pickRule([rule({ productType: 'TRANSFER', percent: 3, agencyId: 'b2' })], 'a1', 'TRANSFER'), null);
// Zero-net trip: nothing, and no division by zero.
assert.equal(commissionLines([rule({ productType: 'HOTEL', percent: 5, appliesTo: 'TOTAL' })], 'a1', nets(), { netPaise: 0n, markupPaise: 0n, sellPaise: 0n }).length, 0);

// Revenue filter whitelists the query string.
const f = revenueFilter({ days: 'abc\r\nX', agency: 'clx123', product: 'HOTEL' });
assert.equal(f.days, '30');
assert.equal(f.query, 'days=30&agency=clx123&product=HOTEL');
assert.equal(revenueFilter({ days: 'all', agency: 'bad id!', product: 'NOPE' }).query, 'days=all');
assert.equal(revenueFilter({ days: 'all' }).since, undefined);
const now = new Date('2026-11-29T00:00:00Z');
assert.equal(revenueFilter({ days: '7' }, now).since!.toISOString(), '2026-11-22T00:00:00.000Z');

console.log('commission-math: all checks passed');
