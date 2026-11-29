// Run: npx tsx lib/tax.check.ts
import assert from 'node:assert';
import { computeTax, taxIsOn } from './tax';
const off = { gstPct: 0, gstBasis: 'TOTAL', tcsPct: 0 };
assert.deepEqual(computeTax(off, { sellPaise: 100000, netPaise: 80000, overseas: true }), { gstPaise: 0, gstBasePaise: 0, tcsPaise: 0, totalPaise: 100000 });
assert.equal(taxIsOn(off), false);
const t = computeTax({ gstPct: 5, gstBasis: 'TOTAL', tcsPct: 5 }, { sellPaise: 100000, netPaise: 80000, overseas: true });
assert.equal(t.gstPaise, 5000); assert.equal(t.tcsPaise, 5250); assert.equal(t.totalPaise, 110250);
const m = computeTax({ gstPct: 18, gstBasis: 'MARKUP', tcsPct: 5 }, { sellPaise: 100000, netPaise: 80000, overseas: false });
assert.equal(m.gstBasePaise, 20000); assert.equal(m.gstPaise, 3600); assert.equal(m.tcsPaise, 0);
assert.equal(computeTax({ gstPct: -3, gstBasis: 'TOTAL', tcsPct: 150 }, { sellPaise: 1000, netPaise: 0, overseas: true }).totalPaise, 1000);
console.log('tax checks passed');
