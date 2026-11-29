// Self-check: cd apps/web && ../../node_modules/.bin/tsx lib/airports.check.ts
import assert from 'node:assert/strict';
import { searchAirports, airportByIata } from './airports';

const first = (q: string) => searchAirports(q)[0]?.iata;
assert.equal(first('HAN'), 'HAN');            // exact code beats "Chandra" (Kolkata)
assert.equal(first('male'), 'MLE');           // accents folded
for (const [q, iata] of [['hanoi', 'HAN'], ['sgn', 'SGN'], ['krabi', 'KBV'], ['baku', 'GYD'], ['almaty', 'ALA'], ['tbilisi', 'TBS'], ['phu quoc', 'PQC'], ['leh', 'IXL'], ['udaipur', 'UDR']] as const) {
  assert.ok(searchAirports(q).some((a) => a.iata === iata), `${q} should find ${iata}`);
}
assert.equal(airportByIata('han')?.iata, 'HAN');
assert.ok(airportByIata('HAN')?.city);
assert.equal(airportByIata('BOM')?.city, 'Mumbai');
console.log('airports.check: all assertions passed');
