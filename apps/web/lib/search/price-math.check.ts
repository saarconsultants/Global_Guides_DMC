// Self-check: ../../node_modules/.bin/tsx lib/search/price-math.check.ts
import assert from 'node:assert/strict';
import { sellMarkups, withMarkup } from './price-math';

assert.deepEqual(sellMarkups(12, '{"HOTEL":8,"FLIGHT":0}'), { HOTEL: 8, FLIGHT: 0, ACTIVITY: 12, TRANSFER: 12 });
assert.deepEqual(sellMarkups(null, null), { HOTEL: 15, FLIGHT: 15, ACTIVITY: 15, TRANSFER: 15 });
assert.deepEqual(sellMarkups(10, 'not json'), { HOTEL: 10, FLIGHT: 10, ACTIVITY: 10, TRANSFER: 10 });
assert.deepEqual(sellMarkups(10, '{"HOTEL":-5,"ACTIVITY":"20","TRANSFER":9000}'), { HOTEL: 10, FLIGHT: 10, ACTIVITY: 10, TRANSFER: 10 });
assert.deepEqual(sellMarkups(10, 'null'), { HOTEL: 10, FLIGHT: 10, ACTIVITY: 10, TRANSFER: 10 });
assert.equal(withMarkup(1_000_000, 12), 1_120_000);
assert.equal(withMarkup(333n, 15), 383);   // 382.95 rounds to 383
assert.equal(withMarkup(500, 0), 500);
console.log('price-math.check: ok');
