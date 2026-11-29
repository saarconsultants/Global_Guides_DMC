// Self-check for the whole-trip markup precedence. Run: cd apps/web && ../../node_modules/.bin/tsx lib/markup.check.ts
import assert from 'node:assert/strict';
import { parseProductMarkup, parseProductOverrides, resolveTripMarkup, resolveTripMarkupPct, type MarkupConfig, type MarkupRule } from './markup';

const lines = { stays: 100_000_00, transfers: 10_000_00, activities: 5_000_00, flights: 40_000_00, visa: 0 };   // net 155,000
const trip = { lines, destinationCodes: ['DXB'], travelDate: '2026-12-20' };
const cfg = (over: Partial<MarkupConfig> = {}): MarkupConfig => ({ defaultPct: 15, productPct: {}, rules: [], ...over });
const dubaiDec: MarkupRule = { id: 'r1', destinations: ['DXB'], start: '2026-12-01', end: '2026-12-31', markupPct: 22 };

// Agency default only: 15% of the whole net.
let r = resolveTripMarkup(cfg(), trip);
assert.equal(r.basis, 'default'); assert.equal(r.markupPaise, 23_250_00n); assert.equal(r.pct, 15);

// Per-product overrides apply line by line; missing products use the default.
r = resolveTripMarkup(cfg({ productPct: { HOTEL: 10, FLIGHT: 5 } }), trip);
// hotel 10,000 + transfer 15% 1,500 + activity 15% 750 + flight 5% 2,000 = 14,250
assert.equal(r.basis, 'product'); assert.equal(r.markupPaise, 14_250_00n); assert.equal(r.pct, 9.2);

// A matching destination/season rule replaces per-product (whole invoice).
r = resolveTripMarkup(cfg({ productPct: { HOTEL: 10 }, rules: [dubaiDec] }), trip);
assert.equal(r.basis, 'rule'); assert.equal(r.markupPaise, 34_100_00n); assert.equal(r.pct, 22);

// A rule that does not match (other month) leaves per-product in charge.
r = resolveTripMarkup(cfg({ productPct: { HOTEL: 10 }, rules: [dubaiDec] }), { ...trip, travelDate: '2027-01-05' });
assert.equal(r.basis, 'product');

// The agent's own % for this proposal beats everything.
r = resolveTripMarkup(cfg({ productPct: { HOTEL: 10 }, rules: [dubaiDec] }), { ...trip, overridePct: 12.5 });
assert.equal(r.basis, 'proposal'); assert.equal(r.markupPaise, 19_375_00n);

// Out-of-range overrides are ignored.
assert.equal(resolveTripMarkup(cfg(), { ...trip, overridePct: -1 }).basis, 'default');
assert.equal(resolveTripMarkup(cfg(), { ...trip, overridePct: 101 }).basis, 'default');

// Empty trip: no markup, default % reported.
r = resolveTripMarkup(cfg({ productPct: { HOTEL: 10 } }), { ...trip, lines: { stays: 0, transfers: 0, activities: 0, flights: 0, visa: 0 } });
assert.equal(r.markupPaise, 0n); assert.equal(r.pct, 15);

// Settings JSON: old INSURANCE key and bad values dropped.
assert.deepEqual(parseProductMarkup('{"HOTEL":12,"INSURANCE":25,"FLIGHT":"x","VISA":150}'), { HOTEL: 12 });
assert.deepEqual(parseProductMarkup('not json'), {});
assert.deepEqual(parseProductMarkup(null), {});

// Fractional % stays in integer maths (12.5% of 999 paise floors to 124).
assert.equal(resolveTripMarkup(cfg({ defaultPct: 12.5 }), { ...trip, lines: { stays: 999, transfers: 0, activities: 0, flights: 0, visa: 0 } }).markupPaise, 124n);

// Settings -> Sales reads the same parser under its older name.
assert.deepEqual(parseProductOverrides('{"HOTEL":12,"FLIGHT":"5"}'), { HOTEL: 12 });

// Rules still resolve on their own (rule present -> its %, else default).
assert.equal(resolveTripMarkupPct(15, { rules: [{ id: 'a', destinations: ['DXB'], markupPct: 22 }], destinationCodes: ['DXB'] }).pct, 22);
assert.equal(resolveTripMarkupPct(15, { rules: [{ id: 'a', destinations: ['DXB'], markupPct: 22 }], destinationCodes: ['BKK'] }).rule, undefined);

console.log('markup.check: all good');
