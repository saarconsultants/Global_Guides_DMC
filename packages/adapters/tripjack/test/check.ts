// Self-check for the Tripjack fare normaliser: party totals, order, refundability.
// Pure: no network, no env. Run: npx tsx packages/adapters/tripjack/test/check.ts
import assert from 'node:assert';
import { normalise } from '../src/flights';

const seg = (id: string, dt: string, at: string) => ({ id, fD: { aI: { code: 'AI', name: 'Air India' }, fN: id }, da: { code: 'DEL' }, aa: { code: 'DXB' }, dt, at, duration: 120 });
const fare = (tf: number, bf: number, rT?: number) => ({ fC: { TF: tf, BF: bf }, rT, cc: 'ECONOMY' });
const raw = { searchResult: { tripInfos: { ONWARD: [
  { sI: [seg('1', '2026-12-15T07:05', '2026-12-15T09:05'), seg('2', '2026-12-15T11:00', '2026-12-15T13:00')],
    totalPriceList: [{ id: 'P1', fareIdentifier: 'PUBLISHED', fd: { ADULT: fare(10000, 8000), CHILD: fare(7500, 6000), INFANT: fare(1000, 900) } }] },
  { sI: [seg('3', '2026-12-15T05:00', '2026-12-15T07:00')],
    totalPriceList: [{ id: 'P2', fareIdentifier: 'NON_REFUNDABLE', fd: { ADULT: fare(9000, 7000, 1) } }] },
  { sI: [seg('4', '2026-12-15T05:00', '2026-12-15T07:00')], totalPriceList: [{ id: 'P3', fd: { ADULT: fare(0, 0) } }] },
] } } };

// 2 adults + 1 child + 1 infant.
const r = normalise(raw, { adults: 2, children: 1, infants: 1 });
// P3 has no adult fare and is always dropped. P2 has no child or infant fare: the child pays the adult fare; no infant fare means no guess, so it is dropped.
assert.deepEqual(r.offers.map((o) => o.priceId), ['P1']);

const two = normalise(raw, { adults: 2, children: 1, infants: 0 });
// P1 = 2 x 10000 + 7500 = 27500; P2 = 3 x 9000 = 27000 (child at adult fare). Cheapest first.
assert.deepEqual(two.offers.map((o) => [o.priceId, o.fare.totalPaise]), [['P2', 2700000], ['P1', 2750000]]);
const p1 = two.offers[1]!;
assert.equal(p1.fare.perAdultPaise, 1000000);
assert.equal(p1.fare.baseFarePaise, 2200000);
assert.equal(p1.fare.taxesPaise, 550000);
assert.equal(p1.refundable, false, 'no rT = not refundable');
assert.equal(two.offers[0]!.refundable, true, 'rT === 1 is refundable, whatever the fare name says');

console.log('tripjack checks passed');
