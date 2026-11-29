// Self-check for per-product markup. Run: cd apps/web && ../../node_modules/.bin/tsx lib/markup.check.ts
import assert from 'node:assert/strict';
import { tripMarkupPaise, effectiveMarkupPct, parseProductOverrides, resolveTripMarkupPct } from './markup';

const net = { stays: 100_000_00, transfers: 10_000_00, activities: 20_000_00, flights: 50_000_00, visa: 0 };

// No overrides: the default % on the whole net (same as the old single-% formula).
assert.equal(tripMarkupPaise(net, { defaultPct: 15, overrides: {} }), (180_000_00n * 1500n) / 10000n);

// Per-product overrides apply to their own product; the rest use the default.
const m = tripMarkupPaise(net, { defaultPct: 15, overrides: { HOTEL: 10, FLIGHT: 5 } });
assert.equal(m, 10_000_00n + 1_500_00n + 3_000_00n + 2_500_00n);   // hotels 10%, transfers 15%, activities 15%, flights 5%
assert.equal(effectiveMarkupPct(net, { defaultPct: 15, overrides: { HOTEL: 10, FLIGHT: 5 } }), 9.44);   // 17,000 / 1,80,000

// A destination/season rule wins over per-product overrides.
assert.equal(tripMarkupPaise(net, { defaultPct: 15, overrides: { HOTEL: 10 }, tripPct: 20 }), 36_000_00n);
assert.equal(effectiveMarkupPct(net, { defaultPct: 15, overrides: { HOTEL: 10 }, tripPct: 20 }), 20);

// Fractional % in integer maths; empty trip falls back to the default for the prefill.
assert.equal(tripMarkupPaise({ stays: 999, transfers: 0, activities: 0, flights: 0, visa: 0 }, { defaultPct: 12.5, overrides: {} }), 124n);
assert.equal(effectiveMarkupPct({ stays: 0, transfers: 0, activities: 0, flights: 0, visa: 0 }, { defaultPct: 12, overrides: { HOTEL: 3 } }), 12);

// Parsing ignores junk, out-of-range values and the retired INSURANCE key.
assert.deepEqual(parseProductOverrides('{"HOTEL":12,"FLIGHT":"5","VISA":150,"INSURANCE":25}'), { HOTEL: 12 });
assert.deepEqual(parseProductOverrides('not json'), {});
assert.deepEqual(parseProductOverrides(null), {});

// Rules still resolve as before (rule present -> its %, else default).
assert.equal(resolveTripMarkupPct(15, { rules: [{ id: 'a', destinations: ['DXB'], markupPct: 22 }], destinationCodes: ['DXB'] }).pct, 22);
assert.equal(resolveTripMarkupPct(15, { rules: [{ id: 'a', destinations: ['DXB'], markupPct: 22 }], destinationCodes: ['BKK'] }).rule, undefined);

console.log('markup: all checks passed');
