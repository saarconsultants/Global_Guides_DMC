// Self-check for commission rule precedence. Run: ../../node_modules/.bin/tsx lib/db/commissions.check.ts
import assert from 'node:assert/strict';
import { pickRules } from './commissions';

const t = (n: number) => new Date(2026, 0, n);
const rule = (id: string, agencyId: string | null, productType: string, updated: number) =>
  ({ id, agencyId, productType, percent: 5, flatPaise: null, updatedAt: t(updated) });

const picked = pickRules([
  rule('plat-hotel', null, 'HOTEL', 1),
  rule('agency-hotel', 'A', 'HOTEL', 1),          // agency beats platform even when older
  rule('plat-flight-old', null, 'FLIGHT', 1),
  rule('plat-flight-new', null, 'FLIGHT', 5),     // duplicate platform rules: newest edit wins
  rule('agency-act-new', 'A', 'ACTIVITY', 9),
  rule('agency-act-old', 'A', 'ACTIVITY', 2),
  rule('other-agency', 'B', 'TRANSFER', 9),       // another agency's rule never applies
], 'A');

assert.equal(picked.get('HOTEL')?.id, 'agency-hotel');
assert.equal(picked.get('FLIGHT')?.id, 'plat-flight-new');
assert.equal(picked.get('ACTIVITY')?.id, 'agency-act-new');
assert.equal(picked.has('TRANSFER'), false);
assert.equal(pickRules([], 'A').size, 0);
console.log('commissions check: ok');
