// Self-check: cd apps/web && ../../node_modules/.bin/tsx lib/ai/plan-helpers.check.ts
import assert from 'node:assert/strict';
import { splitRooms, sortHotelsForTier, rankActivitiesByNotes } from './plan-helpers';
import { cleanRoute, requestedCityCodes } from './suggest-itinerary';

// Rooms: 9 adults default to 5 rooms, every room has an adult, totals kept.
const r9 = splitRooms(9, 0, undefined);
assert.equal(r9.length, 5);
assert.equal(r9.reduce((s, r) => s + r.adults, 0), 9);
assert.ok(r9.every((r) => r.adults >= 1));
// Children dealt round-robin with their ages; missing ages default to 8; ages clamped.
const r = splitRooms(4, 3, 2, [5, 40]);
assert.deepEqual(r.map((x) => x.adults), [2, 2]);
assert.deepEqual(r.map((x) => x.children), [2, 1]);
assert.deepEqual(r.map((x) => x.childAges), [[5, 8], [17]]);
// Never more rooms than adults.
assert.equal(splitRooms(2, 0, 5).length, 2);

// Hotels: standard cheapest first; luxury most stars first.
const h = (id: string, stars: number, p: number) => ({ id, stars, pricePerNightPaise: p } as any);
assert.deepEqual(sortHotelsForTier([h('a', 5, 900), h('b', 3, 100), h('c', 4, 500)], 'standard').map((x) => x.id), ['b', 'c', 'a']);
assert.deepEqual(sortHotelsForTier([h('a', 4, 900), h('b', 5, 800), h('c', 5, 700)], 'luxury').map((x) => x.id), ['c', 'b', 'a']);

// Activities: notes matches first, stable otherwise.
const a = (name: string) => ({ id: name, name } as any);
assert.deepEqual(rankActivitiesByNotes([a('Louvre tour'), a('Cooking class'), a('Seine cruise')], 'wants a cooking class').map((x) => x.name), ['Cooking class', 'Louvre tour', 'Seine cruise']);
assert.deepEqual(rankActivitiesByNotes([a('X'), a('Y')], '').map((x) => x.name), ['X', 'Y']);

// Route cleaning.
const req = requestedCityCodes('Paris, Zurich, Amsterdam');
assert.deepEqual(req, ['PAR', 'ZRH', 'AMS']);
// Over-long total trimmed on the longest stay, order kept.
const over = cleanRoute({ cities: [{ cityCode: 'PAR', nights: 2 }, { cityCode: 'ZRH', nights: 4 }, { cityCode: 'AMS', nights: 2 }] }, req, 7);
assert.deepEqual(over.cities.map((c) => [c.cityCode, c.nights]), [['PAR', 2], ['ZRH', 3], ['AMS', 2]]);
// Short total: add to the longest, order kept; duplicates and extra cities dropped; NaN nights -> 1.
const short = cleanRoute({ cities: [{ cityCode: 'PAR', nights: 'x' }, { cityCode: 'ZRH', nights: 2 }, { cityCode: 'PAR', nights: 5 }, { cityCode: 'DXB', nights: 3 }, { cityCode: 'AMS', nights: 1 }] }, req, 6);
assert.deepEqual(short.cities.map((c) => [c.cityCode, c.nights]), [['PAR', 1], ['ZRH', 4], ['AMS', 1]]);
// A requested city missing -> throw (caller falls back to typed order).
assert.throws(() => cleanRoute({ cities: [{ cityCode: 'PAR', nights: 4 }, { cityCode: 'ZRH', nights: 3 }] }, req, 7));
// More cities than nights -> throw.
assert.throws(() => cleanRoute({ cities: [{ cityCode: 'PAR', nights: 1 }, { cityCode: 'ZRH', nights: 1 }, { cityCode: 'AMS', nights: 1 }] }, req, 2));
// Summary sanitised; non-string summary becomes ''.
assert.equal(cleanRoute({ cities: [{ cityCode: 'PAR', nights: 7 }], summary: { x: 1 } }, ['PAR'], 7).summary, '');
assert.equal(cleanRoute({ cities: [{ cityCode: 'PAR', nights: 7 }], summary: 'y'.repeat(400) }, ['PAR'], 7).summary.length, 300);

console.log('plan-helpers.check: all assertions passed');
