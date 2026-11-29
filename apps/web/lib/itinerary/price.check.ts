// Self-check for the server-side trip price. Run: npx tsx apps/web/lib/itinerary/price.check.ts
import assert from 'node:assert';
import { itineraryNetPaise, itineraryWalletPaise, validateItineraryPrices, walletDebitPaise, ItineraryPriceError } from './price';

const trip = (over: { ppn?: number; transfer?: number; activity?: number; flight?: number; ret?: number; visa?: boolean; insurance?: boolean } = {}): any => ({
  intake: { rooms: [{ adults: 2, children: 1 }] },
  destinations: [{ cityCode: 'DXB', cityName: 'Dubai', nights: 3, stay: { hotel: { pricePerNightPaise: over.ppn ?? 10_000_00 } } }],
  days: [{ inclusions: [{ kind: 'transfer', transfer: { pricePaise: over.transfer ?? 2_000_00 } }], morning: { pricePaise: over.activity ?? 1_500_00 } }],
  visa: [{ countryCode: 'AE', included: over.visa ?? true, pricePaise: 0 }],
  insurance: { included: over.insurance ?? true, pricePaise: 2_500_00 },
  flights: over.flight === undefined ? undefined : { totalPaise: over.flight, return: over.ret === undefined ? undefined : { totalPaise: over.ret } },
});
const throws = (it: any) => assert.throws(() => validateItineraryPrices(it), ItineraryPriceError);

// Normal: 3 nights x 10,000 + 2,000 transfer + 1,500 activity; insurance never counted.
const normal = trip();
validateItineraryPrices(normal);
assert.equal(itineraryNetPaise(normal), 33_500_00);
assert.equal(itineraryWalletPaise(normal), 33_500_00);
// Visa: browser adds line prices (0 here); server uses the agency fee x 3 travellers x 1 visa.
assert.equal(itineraryNetPaise(normal, { visaFeePaise: 0 }), 33_500_00);
assert.equal(itineraryNetPaise(normal, { visaFeePaise: 500_00n }), 33_500_00 + 3 * 500_00);
// Flights are quoted but not wallet-charged.
const withFlight = trip({ flight: 40_000_00, ret: 38_000_00 });
assert.equal(itineraryNetPaise(withFlight), 33_500_00 + 78_000_00);
assert.equal(itineraryWalletPaise(withFlight), 33_500_00);

// Zero is a valid line price.
validateItineraryPrices(trip({ activity: 0, transfer: 0 }));
assert.equal(itineraryNetPaise(trip({ activity: 0, transfer: 0, ppn: 0 })), 0);

// Negative, fractional, non-numeric and unsafe prices are refused.
throws(trip({ ppn: -1 }));
throws(trip({ transfer: -500 }));
throws(trip({ activity: 10.5 }));
throws(trip({ flight: -100 }));
throws(trip({ flight: 100, ret: 0.1 }));
throws(trip({ ppn: NaN }));
throws(trip({ ppn: '100' as any }));
throws(trip({ ppn: Number.MAX_SAFE_INTEGER }));      // total overflows the safe range
throws({ ...normal, destinations: [{ ...normal.destinations[0], nights: -2 }] });

// Wallet debit: never below the live supplier total, never below the recomputed wallet part,
// and an old row's stored net counts minus its flights/visa/insurance.
const q = (netPaise: number, quotedPaise: number) => ({ netPaise, quotedPaise });
assert.equal(walletDebitPaise({ it: normal, storedNetPaise: 0n, visaFeePaise: 0, quotes: [] }), 33_500_00n, 'a tampered zero net is ignored');
assert.equal(walletDebitPaise({ it: normal, storedNetPaise: -5n, visaFeePaise: 0, quotes: [] }), 33_500_00n, 'a negative net is ignored');
assert.equal(walletDebitPaise({ it: normal, storedNetPaise: 33_500_00n + 2_500_00n, visaFeePaise: 0, quotes: [] }), 33_500_00n, 'old row with insurance in its net');
assert.equal(walletDebitPaise({ it: withFlight, storedNetPaise: 33_500_00n + 78_000_00n, visaFeePaise: 0, quotes: [] }), 33_500_00n, 'flights not charged');
assert.equal(walletDebitPaise({ it: normal, storedNetPaise: 33_500_00n + 1_500_00n, visaFeePaise: 500_00n, quotes: [] }), 33_500_00n, 'agency visa fee not charged');
assert.equal(walletDebitPaise({ it: normal, storedNetPaise: 40_000_00n, visaFeePaise: 0, quotes: [] }), 37_500_00n, 'a higher stored net wins (minus its insurance)');
assert.equal(walletDebitPaise({ it: normal, storedNetPaise: 33_500_00n, visaFeePaise: 0, quotes: [q(31_000_00, 30_000_00)] }), 33_500_00n + 1_000_00n, 'accepted rise is added');
assert.equal(walletDebitPaise({ it: normal, storedNetPaise: 33_500_00n, visaFeePaise: 0, quotes: [q(28_000_00, 30_000_00)] }), 33_500_00n - 2_000_00n, 'a supplier price fall is passed on');
assert.equal(walletDebitPaise({ it: normal, storedNetPaise: 33_500_00n, visaFeePaise: 0, quotes: [q(31_000_00, 30_000_00), q(1_000_00, 1_500_00)] }), 33_500_00n + 500_00n, 'a rise and a fall net off');
assert.equal(walletDebitPaise({ it: trip({ ppn: 0, transfer: 0, activity: 0 }), storedNetPaise: 0n, visaFeePaise: 0, quotes: [q(9_000_00, 9_000_00)] }), 9_000_00n, 'never below the live supplier total');

console.log('price.check: all good');
