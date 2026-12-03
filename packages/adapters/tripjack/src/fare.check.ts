// Self-check: flight fares cover the whole party. Run: ../../../node_modules/.bin/tsx src/fare.check.ts
import assert from 'node:assert/strict';
import { normalise, partyFare, searchFlights } from './flights';

// 2 adults at ₹10,000 (₹8,000 base), 1 child with no child fare (pays adult), no infants.
let f = partyFare({ ADULT: { fC: { TF: 10000, BF: 8000 } } }, { adults: 2, children: 1, infants: 0 });
assert.equal(f!.totalPaise, 3_000_000);
assert.equal(f!.baseFarePaise, 2_400_000);
assert.equal(f!.taxesPaise, 600_000);
assert.equal(f!.perAdultPaise, 1_000_000);

// Supplier child and infant fares are used when sent.
f = partyFare({ ADULT: { fC: { TF: 10000, BF: 8000 } }, CHILD: { fC: { TF: 7500, BF: 6000 } }, INFANT: { fC: { TF: 1000, BF: 800 } } }, { adults: 1, children: 2, infants: 1 });
assert.equal(f!.totalPaise, (10000 + 15000 + 1000) * 100);
assert.equal(f!.baseFarePaise, (8000 + 12000 + 800) * 100);

// Infant with no supplier infant fare, or no adult fare: no guess, the offer is dropped (null).
assert.equal(partyFare({ ADULT: { fC: { TF: 5000.55, BF: 4000 } } }, { adults: 1, children: 0, infants: 1 }), null);
assert.equal(partyFare(undefined, { adults: 0, children: -1, infants: 0 }), null);
// Paise rounding; bad counts never go negative or NaN.
f = partyFare({ ADULT: { fC: { TF: 5000.55, BF: 4000 } } }, { adults: 0, children: -1, infants: 0 });
assert.equal(f!.totalPaise, 500_055);
assert.ok(Number.isSafeInteger(f!.taxesPaise));

// Sample fares (no key): priced for every traveller, airports at the ends only.
(async () => {
  const one = await searchFlights({ legs: [{ fromIATA: 'BOM', toIATA: 'MLE', date: '2027-01-10' }], adults: 1, children: 0, infants: 0, cabin: 'ECONOMY' });
  const three = await searchFlights({ legs: [{ fromIATA: 'BOM', toIATA: 'MLE', date: '2027-01-10' }], adults: 2, children: 1, infants: 0, cabin: 'ECONOMY' });
  if (one.source === 'mock') {
    assert.equal(three.offers[0]!.fare.totalPaise, one.offers[0]!.fare.totalPaise * 3);
    const o = three.offers.find((x) => x.segments.length > 1)!;
    assert.equal(o.segments[0]!.departureAirport.code, 'BOM');
    assert.equal(o.segments[o.segments.length - 1]!.arrivalAirport.code, 'MLE');
    assert.notEqual(o.segments[0]!.arrivalAirport.code, 'MLE');
    assert.equal(o.segments[o.segments.length - 1]!.arrivalAirport.city, undefined);
  }
  console.log('fare.check ok');
})();

// Return tickets: only COMBO offers whose way back really returns home count, at one fare for both directions.
{
  const seg = (a: string, b: string, isRs = false) => ({ id: a + b, da: { code: a }, aa: { code: b }, dt: '', at: '', isRs, fD: {} });
  const price = [{ id: 'x', fd: { ADULT: { fC: { TF: 30000, BF: 20000 } } } }];
  const legs = [{ fromIATA: 'DEL', toIATA: 'DXB', date: '2027-01-10' }, { fromIATA: 'DXB', toIATA: 'DEL', date: '2027-01-15' }];
  const raw = { searchResult: { tripInfos: {
    ONWARD: [{ sI: [seg('DEL', 'DXB')], totalPriceList: price }],
    COMBO: [
      { sI: [seg('DEL', 'DXB'), seg('DXB', 'DEL', true)], totalPriceList: price },
      { sI: [seg('DEL', 'DXB')], totalPriceList: price },
      { sI: [seg('DEL', 'DXB'), seg('DXB', 'BOM', true)], totalPriceList: price },
    ] } } };
  const r = normalise(raw, { adults: 2, children: 0, infants: 0, legs });
  if (r.offers.length !== 1 || r.offers[0]!.fare.totalPaise !== 6000000 || r.offers[0]!.returnSegments?.length !== 1 || r.offers[0]!.segments.length !== 1) throw new Error('return ticket check failed');
  const one = normalise(raw, { adults: 1, children: 0, infants: 0, legs: [legs[0]!] });
  if (one.offers.length !== 1 || one.offers[0]!.returnSegments) throw new Error('one-way check failed');
  console.log('return ticket checks passed');
}
