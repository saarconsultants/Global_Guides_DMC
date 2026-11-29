// Self-check for Hotelbeds money helpers: currency conversion and room grouping.
// Pure: no network, no env. Run: npx tsx packages/adapters/hotelbeds/test/check.ts
import assert from 'node:assert';
import { toInrPaiseWith } from '../src/fx';
import { buildOccupancies } from '../src/hotels';

const rates = { eurInr: 100, usdInr: 90 };
assert.equal(toInrPaiseWith(rates, 12.5, 'EUR'), 125000);
assert.equal(toInrPaiseWith(rates, 10, 'USD'), 90000);
assert.equal(toInrPaiseWith(rates, 999, 'INR'), 99900);
assert.throws(() => toInrPaiseWith(rates, 10, 'GBP'), /cannot convert/, 'an unknown currency is refused, never read as EUR');

// Two identical rooms group into one occupancy; a room with a child stays separate with its real age.
assert.deepEqual(buildOccupancies([{ adults: 2 }, { adults: 2 }, { adults: 1, children: 1, childAges: [5] }]), [
  { rooms: 2, adults: 2, children: 0 },
  { rooms: 1, adults: 1, children: 1, paxes: [{ type: 'CH', age: 5 }] },
]);
console.log('hotelbeds checks passed');
