// Self-check for contract pricing. Run: npx tsx apps/web/lib/contracts/price.check.ts
// Made-up numbers (never real contract rates: the repository is public), worked out by hand.
import assert from 'node:assert';
import { contractSchema } from './schema';
import { priceStay, roomFits } from './price';
import { marketAllows } from './markets';

const base = contractSchema.parse({
  resort: { name: 'Sample Resort' }, supplier: 'Test', sourceFiles: ['sample.pdf'], markets: ['IN'], currency: 'USD',
  bookingWindow: { to: '2026-12-31' }, stayWindow: { from: '2026-12-01', to: '2027-09-30' }, minNights: 3,
  noCheckOut: ['2026-12-24', '2026-12-30', '2026-12-31'],
  rooms: [
    { code: 'SBV', name: 'Superior Beach Villa', occupancy: [{ adults: 2, children: 0 }] },
    { code: 'DBV', name: 'Deluxe Beach Villa', occupancy: [{ adults: 3, children: 0 }, { adults: 2, children: 1 }] },
  ],
  periods: [
    { code: 'P1', ranges: [{ from: '2026-12-01', to: '2026-12-23' }, { from: '2027-01-06', to: '2027-04-30' }] },
    { code: 'P2', ranges: [{ from: '2026-12-24', to: '2027-01-05' }] },
    { code: 'P3', ranges: [{ from: '2027-05-01', to: '2027-09-30' }] },
  ],
  rates: [
    { room: 'SBV', period: 'P1', mealPlan: 'AI', price: 700 }, { room: 'SBV', period: 'P2', mealPlan: 'AI', price: 900 }, { room: 'SBV', period: 'P3', mealPlan: 'AI', price: 600 },
    { room: 'DBV', period: 'P1', mealPlan: 'AI', price: 800 }, { room: 'DBV', period: 'P2', mealPlan: 'AI', price: 1000 }, { room: 'DBV', period: 'P3', mealPlan: 'AI', price: 700 },
  ],
  extraGuests: [
    { type: 'adult', ageFrom: 12, ageTo: 99, price: 140 },
    { type: 'child', ageFrom: 5, ageTo: 11.99, price: 70 },
    { type: 'child', ageFrom: 2, ageTo: 4.99, price: 12 },
    { type: 'infant', ageFrom: 0, ageTo: 1.99, price: 0 },
  ],
  transfers: [{ name: 'Speedboat', adult: 120, child: 60, childAgeFrom: 5, childAgeTo: 11.99, infant: 0, includedPerRoom: 2 }],
  festive: [{ date: '2026-12-24', name: 'Christmas Eve dinner', adult: 180, child: 90, childAgeFrom: 5, childAgeTo: 11.99 }],
  taxes: { included: false, greenTaxIncluded: true },
});
const q = (checkIn: string, checkOut: string, rooms: Array<{ adults: number; childAges: number[] }>, today = '2026-11-15') => priceStay(base, { checkIn, checkOut, rooms, today });
const cheapest = (r: ReturnType<typeof priceStay>, room?: string) => { assert.ok(r.ok, JSON.stringify(r)); return r.options.filter((o) => !room || o.roomCode === room)[0]!; };

// 2 adults, 3 nights in season 1: 700 × 3 = 2100, transfers included for both, +10% service, +17% TGST.
assert.equal(cheapest(q('2026-12-20', '2026-12-23', [{ adults: 2, childAges: [] }]), 'SBV').totalUsd, 2702.7);

// 2A + child 8, 4 nights across two seasons with Christmas Eve:
// rooms 800×2 + 1000×2 = 3600; child 70×4 = 280; child transfer 60; festive 180×2 + 90 = 450; ×1.1 ×1.17.
const fam = cheapest(q('2026-12-22', '2026-12-26', [{ adults: 2, childAges: [8] }]));
assert.equal(fam.roomCode, 'DBV');
assert.equal(fam.totalUsd, 5649.93);

// Superior Beach Villa takes 2 adults only.
assert.equal(roomFits(base.rooms[0]!, 3, []), false);
assert.equal(roomFits(base.rooms[1]!, 2, [8]), true);
assert.equal(roomFits(base.rooms[1]!, 2, [8, 6]), false);
assert.equal(roomFits(base.rooms[1]!, 2, [8, 1]), true, 'infants are not counted');

// Rules: minimum stay, no check-out date, booking window, outside the contract.
assert.equal(q('2026-12-20', '2026-12-22', [{ adults: 2, childAges: [] }]).ok, false);
assert.equal(q('2026-12-27', '2026-12-31', [{ adults: 2, childAges: [] }]).ok, false);
assert.equal(q('2027-02-01', '2027-02-05', [{ adults: 2, childAges: [] }], '2027-01-05').ok, false);
assert.equal(q('2027-09-28', '2027-10-02', [{ adults: 2, childAges: [] }]).ok, false);

// Early-booking offer on the room price only; no taxes, green tax added at the island rate.
const offer = contractSchema.parse({
  ...base, resort: { name: 'Guesthouse', inhabitedIsland: true }, minNights: 1, noCheckOut: [], bookingWindow: {}, festive: [], transfers: [],
  offers: [{ name: 'Early bird 10%', pct: 10, daysBefore: 30 }], taxes: { included: true, greenTaxIncluded: false },
});
const o = priceStay(offer, { checkIn: '2027-02-01', checkOut: '2027-02-03', rooms: [{ adults: 2, childAges: [1] }], today: '2026-12-01' });
// 700 × 2 = 1400, −10% = 1260, + green tax $6 × 2 adults (infant exempt) × 2 nights = 24.
assert.ok(o.ok); assert.equal(o.options[0]!.totalUsd, 1284); assert.equal(o.options[0]!.offer, 'Early bird 10%');
const late = priceStay(offer, { checkIn: '2027-02-01', checkOut: '2027-02-03', rooms: [{ adults: 2, childAges: [] }], today: '2027-01-20' });
assert.ok(late.ok); assert.equal(late.options[0]!.totalUsd, 1424, 'no offer under 30 days');

// Package: 2 nights for 1200, 400 per extra night (check-in season), and a meal upgrade by supplement.
const pkg = contractSchema.parse({
  ...offer, offers: [], taxes: { included: true, greenTaxIncluded: true },
  rates: [], packageRates: [{ room: 'SBV', period: 'P1', mealPlan: 'FB', nights: 2, price: 1200, extraNight: 400 }],
});
const p = priceStay(pkg, { checkIn: '2027-02-01', checkOut: '2027-02-05', rooms: [{ adults: 2, childAges: [] }], today: '2026-12-01' });
assert.ok(p.ok); assert.equal(p.options[0]!.totalUsd, 1200 + 400 * 2);
const fixed = contractSchema.parse({ ...pkg, packageRates: [{ room: 'SBV', period: 'P1', mealPlan: 'FB', nights: 2, price: 1200, extraNight: 0 }] });
assert.equal(priceStay(fixed, { checkIn: '2027-02-01', checkOut: '2027-02-05', rooms: [{ adults: 2, childAges: [] }], today: '2026-12-01' }).ok, false, 'extraNight 0: no free extra nights');
const sup = contractSchema.parse({ ...offer, offers: [], taxes: { included: true, greenTaxIncluded: true }, mealSupplements: [{ from: 'AI', to: 'AI_PREMIUM', adult: 50, child: 25, childAgeFrom: 2, childAgeTo: 11.99 }] });
const s = priceStay(sup, { checkIn: '2027-02-01', checkOut: '2027-02-03', rooms: [{ adults: 2, childAges: [] }], today: '2026-12-01' });
assert.ok(s.ok); assert.equal(s.options.find((x) => x.roomCode === 'SBV' && x.mealPlan === 'AI_PREMIUM')!.totalUsd, 1400 + 50 * 2 * 2);

// Extra-guest price by meal plan, and a room-specific transfer allowance.
const mp = contractSchema.parse({
  ...base, noCheckOut: [], festive: [],
  rates: [...base.rates, { room: 'DBV', period: 'P1', mealPlan: 'FB', price: 700 }],
  extraGuests: [{ type: 'adult', ageFrom: 12, ageTo: 99, price: 100, mealPlans: ['FB'] }, { type: 'adult', ageFrom: 12, ageTo: 99, price: 150, mealPlans: ['AI'] }],
  transfers: [{ name: 'Speedboat', adult: 130, includedPerRoom: 2 }, { name: 'Speedboat', adult: 130, includedPerRoom: 3, rooms: ['DBV'] }],
  taxes: { included: true, greenTaxIncluded: true },
});
const m = priceStay(mp, { checkIn: '2027-02-01', checkOut: '2027-02-04', rooms: [{ adults: 3, childAges: [] }], today: '2026-12-01' });
assert.ok(m.ok);
assert.equal(m.options.find((x) => x.mealPlan === 'FB')!.totalUsd, 700 * 3 + 100 * 3, 'FB extra adult, transfers free for 3 in DBV');
assert.equal(m.options.find((x) => x.mealPlan === 'AI')!.totalUsd, 800 * 3 + 150 * 3);

// Blackouts, short-stay supplement, one-way transfer prices.
const bx = contractSchema.parse({ ...offer, offers: [], taxes: { included: true, greenTaxIncluded: true }, blackouts: [{ from: '2027-02-02', to: '2027-02-02' }] });
assert.equal(priceStay(bx, { checkIn: '2027-02-01', checkOut: '2027-02-03', rooms: [{ adults: 2, childAges: [] }], today: '2026-12-01' }).ok, false);
const ss = contractSchema.parse({ ...offer, offers: [], taxes: { included: true, greenTaxIncluded: true }, shortStaySupplements: [{ maxNights: 1, perRoomNight: 75 }, { maxNights: 2, perRoomNight: 25 }], transfers: [{ name: 'Boat', adult: 20, oneWay: true }] });
const sr = priceStay(ss, { checkIn: '2027-02-01', checkOut: '2027-02-03', rooms: [{ adults: 2, childAges: [] }], today: '2026-12-01' });
assert.ok(sr.ok); assert.equal(sr.options.find((x) => x.roomCode === 'SBV')!.totalUsd, 1400 + 25 * 2 + 20 * 2 * 2);

// Markets.
assert.equal(marketAllows(['IN'], 'IN'), true);
assert.equal(marketAllows(['ASIA', 'ME'], 'IN'), true);
assert.equal(marketAllows(['GCC'], 'IN'), false);
assert.equal(marketAllows(['ALL'], 'GB'), true);
assert.equal(marketAllows(['OTHER'], 'GB'), false);

console.log('contract price checks passed');
