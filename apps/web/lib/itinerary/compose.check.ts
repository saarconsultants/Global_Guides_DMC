// Self-check for the trip skeleton. Run: cd apps/web && ../../node_modules/.bin/tsx lib/itinerary/compose.check.ts
import assert from 'node:assert';
import { composeItinerary, drivableBetween, applyTemplateNarratives } from './compose';
import { stopIndexOfDay, hotelOfDay, splitNights, pickupBeforeFlight, perHead } from './display';
import { useItineraryStore, transfersTiedToHotel } from './store';
import type { IntakeForm } from './types';
import { CITIES } from '@/lib/cities';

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

// Hotel times are UTC wall-clock, so a UTC server and an India browser both read 14:00 / 12:00.
it = composeItinerary(intake([['PAR', 'Paris', 3]]));
assert.equal(it.destinations[0]!.stay!.checkIn, '2026-12-10T14:00:00.000Z');
assert.equal(it.destinations[0]!.stay!.checkOut, '2026-12-13T12:00:00.000Z');

// The same city twice (Paris, Amsterdam, Paris): each stop keeps its own days and hotel.
it = composeItinerary(intake([['PAR', 'Paris', 2], ['AMS', 'Amsterdam', 2], ['PAR', 'Paris', 1]]));
assert.deepEqual(it.days.map((d) => stopIndexOfDay(it, d)), [0, 0, 1, 1, 2, 2], 'departure day belongs to the last stop');
const store = useItineraryStore.getState();
store.upsert(it);
const other = { ...it.destinations[0]!.stay!.hotel, id: 'sample-other', name: 'Other Paris hotel' };
useItineraryStore.getState().changeHotel(it.id, 2, other);
let after = useItineraryStore.getState().byId[it.id]!;
assert.notEqual(after.destinations[0]!.stay!.hotel.name, 'Other Paris hotel', 'first Paris stop untouched');
assert.equal(after.destinations[2]!.stay!.hotel.name, 'Other Paris hotel');
assert.equal(after.destinations[2]!.stay!.checkIn, '2026-12-14T14:00:00.000Z');
assert.equal(hotelOfDay(after, after.days[5]!)?.name, 'Other Paris hotel');
assert.equal(after.days[1]!.overnightAtHotelId, it.destinations[0]!.stay!.hotel.id);
useItineraryStore.getState().removeHotel(it.id, 0);
after = useItineraryStore.getState().byId[it.id]!;
assert.equal(after.destinations[0]!.stay, undefined); assert.ok(after.destinations[2]!.stay);
assert.ok(after.pricePaise < it.pricePaise, 'removing a hotel lowers the net');
assert.deepEqual(transfersTiedToHotel(after, 1), [], 'sample transfers are not tied to a hotel');
// A live transfer priced to a hotel survives a room change (same hotel) but not a hotel change.
const liveTx = { ...(after.days[0]!.inclusions[0] as { transfer: import('./types').Transfer }).transfer, id: 'HBT-1' };
useItineraryStore.getState().addTransfer(it.id, 4, liveTx);   // day 4: an Amsterdam day
const amsHotel = after.destinations[1]!.stay!.hotel;
useItineraryStore.getState().changeHotel(it.id, 1, { ...amsHotel, room: { ...amsHotel.room, name: 'Bigger room' } });
assert.ok(useItineraryStore.getState().byId[it.id]!.days[3]!.inclusions.some((i) => i.kind === 'transfer' && i.transfer.id === 'HBT-1'), 'room change keeps live transfers');
useItineraryStore.getState().changeHotel(it.id, 1, { ...amsHotel, id: 'sample-ams-2' });
assert.ok(!useItineraryStore.getState().byId[it.id]!.days[3]!.inclusions.some((i) => i.kind === 'transfer' && i.transfer.id === 'HBT-1'), 'hotel change drops live transfers');

// A package's own day text replaces the generic one (same day and city only); prices unchanged.
it = composeItinerary(intake([['PAR', 'Paris', 3]]));
const before = it.pricePaise;
assert.equal(applyTemplateNarratives(it, JSON.stringify([{ dayNo: 2, cityCode: 'PAR', narrative: ' Louvre morning. ' }, { dayNo: 3, cityCode: 'ROM', narrative: 'x' }, { dayNo: 1, narrative: '' }])), 1);
assert.equal(it.days[1]!.narrative, 'Louvre morning.');
assert.equal(applyTemplateNarratives(it, 'not json'), 0);
assert.equal(it.pricePaise, before);

// Total nights shared across cities; a late-night flight is picked up the evening before.
assert.deepEqual(splitNights(7, 3), [3, 2, 2]);
assert.deepEqual(splitNights(2, 3), [1, 1, 1]);
assert.deepEqual(splitNights(5, 1), [5]);
assert.deepEqual(pickupBeforeFlight('14:30', '2026-12-10'), { date: '2026-12-10', time: '11:30' });
assert.deepEqual(pickupBeforeFlight('01:30', '2026-12-10'), { date: '2026-12-09', time: '22:30' });
assert.deepEqual(pickupBeforeFlight('00:30', '2026-01-01'), { date: '2025-12-31', time: '21:30' });
assert.equal(pickupBeforeFlight(undefined, '2026-12-10'), undefined);

// Families see a per-person figure; adults-only parties a per-adult one; always worked out from the total.
assert.deepEqual(perHead([{ adults: 2, children: 2 }], 400000), { label: 'Per person', paise: 100000 });
assert.deepEqual(perHead([{ adults: 2, children: 0 }, { adults: 1, children: 0 }], 300001n), { label: 'Per adult', paise: 100000 });
assert.deepEqual(perHead(undefined, 5000), { label: 'Per adult', paise: 5000 });

// Every catalogue city's visa row reads as a country name, never a bare code.
for (const c of CITIES) {
  const v = composeItinerary(intake([[c.code, c.name, 1]])).visa[0];
  if (v) assert.notEqual(v.country, v.countryCode, `${c.code}: visa row shows a code`);
}

console.log('compose.check: all good');
