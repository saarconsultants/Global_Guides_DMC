// Self-check for Leamigo money logic: ticket choice, cancellation charge, currency conversion.
// Pure: no network, no env. Run: npx tsx packages/adapters/leamigo/test/check.ts
import assert from 'node:assert';
import { ticketsForParty, activityPolicyFrom } from '../src/activities';
import { chargePctNow, cancelChargePct, readCancelResult } from '../src/booking';
import { minorToInrPaise, extraRates } from '../src/fx';
import { rentalTotalAddsUp } from '../src/rentals';

const t = (id: string, name: string, price: number, from?: number, to?: number) => ({ id, name, price, status: 'active', range_from: from, range_to: to });
const perPerson = { pricing_type: 'per_person', tickets: [
  t('ADULT', 'Adult', 100, 12, 99), t('SENIOR', 'Senior 65+', 70, 65, 99), t('STUDENT', 'Student', 60, 12, 30),
  t('CHILD', 'Child', 50, 3, 11), t('INFANT', 'Infant', 0, 0, 2),
] };
const names = (r: ReturnType<typeof ticketsForParty>) => (r ?? []).map((l) => `${l.ticket.id}x${l.quantity}`).sort().join(' ');

// Adults never get a concession ticket, however cheap.
assert.equal(names(ticketsForParty(perPerson, 2, 0)), 'ADULTx2');
// Ages known: a 1-year-old gets the infant ticket, an 8-year-old the child ticket.
assert.equal(names(ticketsForParty(perPerson, 2, 2, [1, 8])), 'ADULTx2 CHILDx1 INFANTx1');
// No ages: never the infant ticket for every child.
assert.equal(names(ticketsForParty(perPerson, 2, 2)), 'ADULTx2 CHILDx2');
// A 14-year-old is covered only by adult-band tickets: gets the adult ticket, not student.
assert.equal(names(ticketsForParty(perPerson, 1, 1, [14])), 'ADULTx2');
// Tickets without age ranges: an 8-year-old never gets the (cheaper) infant ticket; a 1-year-old does.
const noRanges = { pricing_type: 'per_person', tickets: [t('A', 'Adult', 100), t('C', 'Child', 50), t('I', 'Infant', 0)] };
assert.equal(names(ticketsForParty(noRanges, 1, 2, [8, 1])), 'Ax1 Cx1 Ix1');
// Only concession tickets on sale: not sold (listing instead).
assert.equal(ticketsForParty({ pricing_type: 'per_person', tickets: [t('S', 'Senior', 10, 65, 99)] }, 2, 0), null);
// Per group: one ticket. Ranged per ticket: smallest covering range, else enough of the largest.
assert.equal(names(ticketsForParty({ pricing_type: 'per_group', default_capacity: 6, tickets: [t('G', 'Private car', 300)] }, 4, 1)), 'Gx1');
const ranged = { pricing_type: 'per_ticket', tickets: [t('S', '1-3 pax', 100, 1, 3), t('L', '4-6 pax', 150, 4, 6)] };
assert.equal(names(ticketsForParty(ranged, 2, 0)), 'Sx1');
assert.equal(names(ticketsForParty(ranged, 9, 0)), 'Lx2');

// chargePctNow: on a boundary, between rules, empty rules.
const pickup = new Date('2026-12-20T10:00:00Z');
const rules = { freeCancellation: false, rules: [{ hoursBefore: 48, chargePct: 0 }, { hoursBefore: 24, chargePct: 50 }, { hoursBefore: 0, chargePct: 100 }] };
assert.equal(chargePctNow(rules, pickup, new Date('2026-12-18T10:00:00Z')), 0, 'exactly 48h before = free');
assert.equal(chargePctNow(rules, pickup, new Date('2026-12-18T11:00:00Z')), 50);
assert.equal(chargePctNow(rules, pickup, new Date('2026-12-20T09:00:00Z')), 100);
assert.equal(chargePctNow({ freeCancellation: true, rules: [] }, pickup, new Date('2026-12-19T10:00:00Z')), 0);
assert.equal(chargePctNow({ freeCancellation: true, rules: [] }, pickup, new Date('2026-12-21T10:00:00Z')), 100, 'after pickup');
assert.equal(chargePctNow({ freeCancellation: false, rules: [] }, pickup, new Date('2026-12-19T10:00:00Z')), 100);

// cancelChargePct: the UTC timeline wins; without it the local time is read on the safe side (UTC+14).
const tl = { ...rules, timeline: [{ until: '2026-12-19T00:00:00Z', chargePct: 0 }, { until: '2026-12-20T10:00:00Z', chargePct: 50 }] };
assert.deepEqual(cancelChargePct(tl, '2026-12-20', '10:00', new Date('2026-12-18T23:00:00Z')), { pct: 0, estimate: false });
assert.deepEqual(cancelChargePct(tl, '2026-12-20', '10:00', new Date('2026-12-21T00:00:00Z')), { pct: 100, estimate: false });
// 49h on the clock, but in UTC+14 that is 35h away: 50%, never the generous 0%.
assert.deepEqual(cancelChargePct(rules, '2026-12-20', '10:00', new Date('2026-12-18T09:00:00Z')), { pct: 50, estimate: true });

// Headout activity policy: free until N minutes before.
const hp = activityPolicyFrom({ cancellable: true, cancellableUpToInMinutes: 1440 });
assert.equal(chargePctNow(hp, pickup, new Date('2026-12-19T09:00:00Z')), 0);
assert.equal(chargePctNow(hp, pickup, new Date('2026-12-19T11:00:00Z')), 100);

// A missing penalty is unknown, never zero.
assert.deepEqual(readCancelResult({ status: 'cancelled' }), { status: 'cancelled', penaltyMinor: null, payableMinor: null });
assert.deepEqual(readCancelResult({ status: 'cancelled', penalty_amount: 0, supplier_payable_amount: 5000 }), { status: 'cancelled', penaltyMinor: 0, payableMinor: 5000 });

// Currency: two-decimal, zero-decimal, unknown.
const rates = { INR: 1, USD: 90, JPY: 0.6 };
assert.equal(minorToInrPaise(rates, 1250, 'USD', 2), 112500);   // $12.50 → ₹1,125
assert.equal(minorToInrPaise(rates, 1000, 'JPY', 0), 60000);    // ¥1000 → ₹600
assert.equal(minorToInrPaise(rates, 1000, 'LKR', 2), null);
process.env.FX_BUFFER_PCT = '10';
assert.equal(minorToInrPaise(rates, 1250, 'USD', 2), 123750, 'FX_BUFFER_PCT cushion');
assert.equal(minorToInrPaise({ INR: 1 }, 1250, 'INR', 2), 1250, 'no cushion on rupees');
delete process.env.FX_BUFFER_PCT;
assert.deepEqual(extraRates('{"vnd":0.0035,"bad":-1}'), { VND: 0.0035 });
assert.deepEqual(extraRates('not json'), {});

console.log('leamigo checks passed');

// A 200 web page (wrong address) is an error, never "nothing found".
void (async () => {
  const { lmCall } = await import('../src/client');
  const realFetch = globalThis.fetch, realKey = process.env.LEAMIGO_API_KEY;
  process.env.LEAMIGO_API_KEY = 'test';
  globalThis.fetch = (async () => new Response('<html>docs</html>', { status: 200 })) as typeof fetch;
  await assert.rejects(lmCall('/v1/activities'), (e: any) => e.code === 'NOT_JSON');
  globalThis.fetch = (async () => new Response('{"data":[]}', { status: 200 })) as typeof fetch;
  assert.deepEqual(await lmCall('/v1/activities'), { data: [] });
  globalThis.fetch = realFetch; process.env.LEAMIGO_API_KEY = realKey;
})();

// Rentals: a total that matches price per hour x hours is sold; one equal to a single hour (live Delhi, 2026-12-04) is not.
const rent = (perHour: number, hours: number, total: number) => ({ hourly_pricing: { price_per_hour_cents: perHour, charged_hours: hours }, supplier_total: { payable_to_supplier: total, supplier_currency: 'INR', precision: 2 } });
assert.equal(rentalTotalAddsUp(rent(50000, 5, 250000)), true);
assert.equal(rentalTotalAddsUp(rent(50000, 5, 265000)), true, 'small surcharge is fine');
assert.equal(rentalTotalAddsUp(rent(15086961, 5, 15086961)), false, 'total of one hour for five');
assert.equal(rentalTotalAddsUp({ hourly_pricing: {}, supplier_total: { payable_to_supplier: 9, supplier_currency: 'INR', precision: 2 } }), true, 'no hourly data: keep');
console.log('rentals ok');
