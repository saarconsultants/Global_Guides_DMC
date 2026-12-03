// Run: npx tsx lib/itinerary/add-to-trip.check.ts
import assert from 'node:assert';
import { fitsTrip, type TripNeed } from './add-to-trip';
import { itineraryPriceBreakdown, validateItineraryPrices, walletDebitPaise } from './price';
const day = (o: object) => ({ dayNo: 2, date: '2027-01-13', type: 'stay', cityCode: 'DXB', cityName: 'Dubai', narrative: '', inclusions: [], ...o }) as any;
const rooms = [{ adults: 2, children: 1 }] as any;
const need: TripNeed = { kind: 'activity', date: '2027-01-13', cityCode: 'DXB', adults: 2, children: 1 };
assert.deepEqual(fitsTrip({ days: [day({ morning: {} })], rooms }, need)[0]!.free, ['afternoon', 'evening']);
assert.equal(fitsTrip({ days: [day({})], rooms }, { ...need, adults: 3 }).length, 0);
assert.equal(fitsTrip({ days: [day({})], rooms }, { ...need, adults: 3, children: 0, headsOnly: true, kind: 'rental' }).length, 1);
assert.equal(fitsTrip({ days: [day({})], rooms }, { ...need, date: '2027-01-14' }).length, 0);
assert.equal(fitsTrip({ days: [day({})], rooms }, { ...need, cityCode: 'DEL' }).length, 0);
assert.equal(fitsTrip({ days: [day({})], rooms }, { ...need, kind: 'arrival' }).length, 0);
assert.equal(fitsTrip({ days: [day({ morning: {}, afternoon: {}, evening: {} })], rooms }, need).length, 0);
assert.equal(fitsTrip({ days: [day({ type: 'transit', fromCityCode: 'AUH' })], rooms }, { ...need, kind: 'inter-city', fromCityCode: 'AUH' }).length, 1);
// The agency's own items: in the quote, never in the wallet charge.
const trip = (p: unknown) => ({ destinations: [], visa: [], insurance: { included: false, pricePaise: 0, description: '' }, intake: { rooms }, days: [day({ inclusions: [{ kind: 'own', item: { id: 'o', name: 'Guide', pricePaise: p } }, { kind: 'transfer', transfer: { pricePaise: 1000 } }] })] }) as any;
const b = itineraryPriceBreakdown(trip(5000));
assert.deepEqual([b.own, b.total, b.wallet], [5000, 6000, 1000]);
assert.equal(walletDebitPaise({ it: trip(5000), storedNetPaise: 6000n, visaFeePaise: 0, quotes: [] }), 1000n);
for (const bad of [-1, 1.5, '5', NaN]) assert.throws(() => validateItineraryPrices(trip(bad)));
console.log('add-to-trip and own-item checks passed');
