// Self-check for Hotelbeds money helpers: currency conversion and room grouping.
// Pure: no network. Run: npx tsx packages/adapters/hotelbeds/test/check.ts
import assert from 'node:assert';
import { toInrPaiseWith } from '../src/fx';
import { buildOccupancies } from '../src/hotels';

const rates = { eurInr: 100, usdInr: 90 };
assert.equal(toInrPaiseWith(rates, 12.5, 'EUR'), 125000);
assert.equal(toInrPaiseWith(rates, 10, 'USD'), 90000);
assert.equal(toInrPaiseWith(rates, 999, 'INR'), 99900);
assert.throws(() => toInrPaiseWith(rates, 10, 'GBP'), /cannot convert/, 'an unknown currency is refused, never read as EUR');
// FX_BUFFER_PCT adds its cushion to foreign currencies only, capped at 20%.
process.env.FX_BUFFER_PCT = '10';
assert.equal(toInrPaiseWith(rates, 12.5, 'EUR'), 137500);
assert.equal(toInrPaiseWith(rates, 999, 'INR'), 99900);
process.env.FX_BUFFER_PCT = '90';
assert.equal(toInrPaiseWith(rates, 10, 'USD'), 108000);
delete process.env.FX_BUFFER_PCT;

// Two identical rooms group into one occupancy; a room with a child stays separate with its real age.
assert.deepEqual(buildOccupancies([{ adults: 2 }, { adults: 2 }, { adults: 1, children: 1, childAges: [5] }]), [
  { rooms: 2, adults: 2, children: 0 },
  { rooms: 1, adults: 1, children: 1, paxes: [{ type: 'CH', age: 5 }] },
]);
console.log('hotelbeds checks passed');
