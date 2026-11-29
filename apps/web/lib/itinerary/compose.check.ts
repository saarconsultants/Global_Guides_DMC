// Self-check for the trip skeleton. Run: cd apps/web && ../../node_modules/.bin/tsx lib/itinerary/compose.check.ts
import assert from 'node:assert';
import { composeItinerary, drivableBetween } from './compose';
import type { IntakeForm } from './types';

const intake = (dests: Array<[string, string, number]>, over: Partial<IntakeForm> = {}): IntakeForm => ({
  destinations: dests.map(([cityCode, cityName, nights]) => ({ cityCode, cityName, countryCode: '', nights })),
  leavingFromCode: 'BOM', leavingFromName: 'Mumbai', nationality: 'IN', departureDate: '2026-12-10',
  rooms: [{ adults: 2, children: 0 }], addTransfers: true, ...over,
});
const transfers = (it: ReturnType<typeof composeItinerary>) => it.days.flatMap((d) => d.inclusions.filter((i) => i.kind === 'transfer'));

// A city with no hotel (BCN has no sample hotel) keeps its days and dates; the departure day stays.
let it = composeItinerary(intake([['PAR', 'Paris', 3], ['BCN', 'Barcelona', 2]]));
assert.equal(it.days.length, 6, '3 + 2 nights + departure day');
assert.equal(it.destinations[1]!.stay, undefined);
assert.deepEqual(it.days.map((d) => d.date), ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15']);
assert.equal(it.days[3]!.type, 'transit'); assert.equal(it.days[3]!.cityCode, 'BCN');
assert.equal(it.days[5]!.type, 'departure');
assert.equal(it.days[5]!.inclusions.length, 0, 'no hotel to drive from');
assert.equal(it.days[4]!.overnightAtHotelId, undefined);

// Hotel-less first city: its days start on day 1, the next city follows after its nights.
it = composeItinerary(intake([['BCN', 'Barcelona', 2], ['PAR', 'Paris', 3]]));
assert.equal(it.days[0]!.cityCode, 'BCN'); assert.equal(it.days[0]!.type, 'arrival');
assert.equal(it.days[2]!.cityCode, 'PAR'); assert.equal(it.days[2]!.date, '2026-12-12');

// Untick "Include private transfers": no transfer anywhere, and no day text promising one.
it = composeItinerary(intake([['PAR', 'Paris', 3], ['ZRH', 'Zurich', 2]], { addTransfers: false }));
assert.equal(transfers(it).length, 0);
assert.ok(it.days.every((d) => !/transfer/i.test(d.narrative)));

// Far-apart cities get no made-up car transfer between them.
assert.equal(drivableBetween('DXB', 'BKK'), false);
assert.equal(drivableBetween('PAR', 'ROM'), false);
it = composeItinerary(intake([['DXB', 'Dubai', 3], ['BKK', 'Bangkok', 3]]));
assert.ok(!transfers(it).some((t) => t.kind === 'transfer' && t.transfer.kind === 'inter-city'));
assert.equal(it.days[3]!.narrative, 'Travel from Dubai to Bangkok.');
// Close cities in one country still get a road transfer.
assert.equal(drivableBetween('DEL', 'JAI'), true);

// No visa row for the travellers' own country; insurance never included.
it = composeItinerary(intake([['DEL', 'Delhi', 2], ['DXB', 'Dubai', 2]]));
assert.deepEqual(it.visa.map((v) => v.countryCode), ['AE']);
assert.equal(it.insurance.included, false); assert.equal(it.insurance.pricePaise, 0);

console.log('compose.check: all good');
