// Self-check: ../../node_modules/.bin/tsx lib/itinerary/sell-view.check.ts
// A counsellor's customer-level trip must turn back into exactly the owner's net, so the server prices it the same.
import assert from 'node:assert';
import { counsellorMarkup, downBy, scaleHotel, scaleItinerary, sellPcts, upBy } from './sell-view';
import { roomChoices } from './rooms';
import { hotelsForCity } from './mock-inventory';
import { itineraryPriceBreakdown, validateItineraryPrices, ItineraryPriceError } from './price';
import { resolveTripMarkup } from '@/lib/markup';

// Whole paise survive the round trip at any markup.
for (const pct of [0, 7.5, 12, 15, 18, 33.3, 100]) for (let n = 0; n < 20_000; n += 37) assert.equal(downBy(pct)(upBy(pct)(n)), n, `${n} @ ${pct}%`);

const pcts = sellPcts({ defaultPct: 18, productPct: { HOTEL: 12, FLIGHT: 5 } });
assert.deepEqual(pcts, { HOTEL: 12, TRANSFER: 18, ACTIVITY: 18, FLIGHT: 5, VISA: 18, OWN: 18 });

const net: any = {
  id: 't', intake: { rooms: [{ adults: 2, children: 0 }], departureDate: '2027-01-10' },
  destinations: [{ cityCode: 'PAR', cityName: 'Paris', nights: 3, stay: { checkIn: '', checkOut: '', hotel: { id: 'h', pricePerNightPaise: 1_320_001, roomOptions: [{ roomName: 'D', board: 'RO', refundable: true, pricePerNightPaise: 790_003, totalPaise: 2_370_009 }] } } }],
  days: [{ dayNo: 1, inclusions: [{ kind: 'transfer', transfer: { id: 'x', pricePaise: 455_555, supplierInfo: { features: [], extras: [{ id: 'e', name: 'Seat', pricePaise: null }] } } }, { kind: 'note', text: 'hi' }], morning: { id: 'a', pricePaise: 99_999, perPersonPaise: 49_999 } }],
  flights: { totalPaise: 4_000_017, return: { totalPaise: 3_800_011 } },
  visa: [{ countryCode: 'FR', included: true, pricePaise: 500_00 }],
  insurance: { included: false, pricePaise: 0 }, pricePaise: 0, pricePerAdultPaise: 0,
};
const sell = scaleItinerary(net, pcts, 'up');
assert.equal(sell.destinations[0]!.stay!.hotel.pricePerNightPaise, upBy(12)(1_320_001));
assert.equal(sell.destinations[0]!.stay!.hotel.roomOptions![0]!.totalPaise, upBy(12)(2_370_009));
assert.equal((sell.days[0]!.inclusions[0] as any).transfer.pricePaise, upBy(18)(455_555));
assert.equal((sell.days[0]!.inclusions[0] as any).transfer.supplierInfo.extras[0].pricePaise, null);
assert.equal(sell.flights!.return!.totalPaise, upBy(5)(3_800_011));
assert.ok(sell.pricePaise > itineraryPriceBreakdown(net).total);
assert.equal(sell.sellLevel, true, 'a raised trip is marked, so saving lowers it exactly once');
const back = scaleItinerary(sell, pcts, 'down');
assert.equal(back.sellLevel, undefined);
// Same lines as the owner's net trip, so the server's breakdown, markup and stored JSON match.
assert.deepEqual(itineraryPriceBreakdown(back), itineraryPriceBreakdown(net));
assert.equal(JSON.stringify(back.destinations), JSON.stringify(net.destinations));
assert.equal(JSON.stringify(back.days), JSON.stringify(net.days));

// Junk from the browser stays junk, so validation still refuses it.
assert.throws(() => validateItineraryPrices(scaleItinerary({ ...net, destinations: [{ ...net.destinations[0], stay: { hotel: { pricePerNightPaise: '1' } } }] }, pcts, 'down')), ItineraryPriceError);
assert.throws(() => validateItineraryPrices(scaleItinerary({ ...net, days: [{ inclusions: [], morning: { pricePaise: -500 } }] }, pcts, 'down')), ItineraryPriceError);

// The counsellor's builder gets no markup %: with no rule its total is the line sum, which is what the server
// charges when no destination/season rule applies (product markups, give or take a paisa per line).
const cfg = { defaultPct: 18, productPct: { HOTEL: 12, FLIGHT: 5 }, rules: [{ id: 'r', destinations: ['PAR'], start: '2027-01-01', end: '2027-01-31', markupPct: 25 }] };
const cm = counsellorMarkup(cfg);
assert.equal(cm.defaultPct, 0); assert.deepEqual(cm.productPct, {});
assert.equal(cm.rules[0]!.markupPct, Math.round(((125 / 118) - 1) * 10000) / 100);
const lines = itineraryPriceBreakdown(net), sellLines = itineraryPriceBreakdown(sell);
const off = { lines, destinationCodes: ['DXB'], travelDate: '2027-01-10' };
const owner = resolveTripMarkup(cfg, off);
assert.equal(resolveTripMarkup(cm, { ...off, lines: sellLines }).markupPaise, 0n);
assert.ok(Math.abs(sellLines.total - (lines.total + Number(owner.markupPaise))) <= 6, 'counsellor total = owner customer price');
// A matching rule: same customer total when the products sit at the default % (to the basis point markups are kept in).
const flat = { ...cfg, productPct: {} };
const flatSell = itineraryPriceBreakdown(scaleItinerary(net, sellPcts(flat), 'up'));
const on = { lines, destinationCodes: ['PAR'], travelDate: '2027-01-10' };
const ownerRule = lines.total + Number(resolveTripMarkup(flat, on).markupPaise);
const counsellorRule = flatSell.total + Number(resolveTripMarkup(counsellorMarkup(flat), { ...on, lines: flatSell }).markupPaise);
assert.ok(Math.abs(ownerRule - counsellorRule) <= ownerRule / 10_000, `${ownerRule} vs ${counsellorRule}`);

// Changing room on a sample hotel in a counsellor's builder keeps the customer level (never the bundled net tiers).
const sample = hotelsForCity('DXB')[0]!;
const raised = scaleHotel(sample, upBy(18));
const netTiers = roomChoices(sample), sellTiers = roomChoices(raised, true);
sellTiers.forEach((c, i) => assert.ok(Math.abs(c.pricePerNightPaise - upBy(18)(netTiers[i]!.pricePerNightPaise)) <= 1, `${c.roomName} ${c.board}`));
const switched = { ...raised, room: { ...raised.room, name: sellTiers[4]!.roomName }, mealPlan: sellTiers[4]!.board, pricePerNightPaise: sellTiers[4]!.pricePerNightPaise };
roomChoices(switched, true).forEach((c, i) => assert.ok(Math.abs(c.pricePerNightPaise - sellTiers[i]!.pricePerNightPaise) <= 1, 'switching again does not compound'));

console.log('sell-view.check: ok');
