// Self-check for parseBusinessForm. Run: cd apps/web && ../../node_modules/.bin/tsx lib/settings/business.check.ts
import assert from 'node:assert/strict';
import { parseBusinessForm } from './business';

const form = (o: Record<string, string>) => (k: string) => (k in o ? o[k]! : null);
const ok = (o: Record<string, string>) => { const r = parseBusinessForm(form(o)); assert.ok(r.ok, !r.ok ? r.error : ''); return (r as any).data; };
const bad = (o: Record<string, string>) => assert.equal(parseBusinessForm(form(o)).ok, false, JSON.stringify(o));

// Empty form: everything off / null.
const empty = ok({});
assert.equal(empty.gstPct, 0); assert.equal(empty.tcsPct, 0); assert.equal(empty.gstBasis, 'TOTAL');
assert.equal(empty.legalName, null); assert.equal(empty.showTaxBreakdown, false); assert.equal(empty.website, null);

// GSTIN normalised, state code derived, PAN must match.
const g = ok({ gstin: ' 27abcde1234f1z5 ', pan: 'abcde1234f', gstPct: '5', gstBasis: 'MARKUP', tcsPct: '5', showTaxBreakdown: 'on', website: 'www.agency.in', invoicePrefix: 'ww/' });
assert.equal(g.gstin, '27ABCDE1234F1Z5'); assert.equal(g.stateCode, '27'); assert.equal(g.pan, 'ABCDE1234F');
assert.equal(g.gstPct, 5); assert.equal(g.gstBasis, 'MARKUP'); assert.equal(g.tcsPct, 5); assert.equal(g.showTaxBreakdown, true);
assert.equal(g.website, 'https://www.agency.in'); assert.equal(g.invoicePrefix, 'WW/');
bad({ gstin: '27ABCDE1234F1Z5', pan: 'ZZZZZ9999Z' });     // PAN not inside GSTIN
bad({ gstin: '27ABCDE1234F1Z5', stateCode: '29' });       // state differs from GSTIN
bad({ gstin: 'NOTAGSTIN' });
bad({ pan: '12345' });
bad({ stateCode: '7' });

// Rates: 0..28 GST, 0..20 TCS; rounded to 2 decimals.
assert.equal(ok({ gstPct: '18' }).gstPct, 18);
assert.equal(ok({ gstPct: '4.999' }).gstPct, 5);
bad({ gstPct: '-1' }); bad({ gstPct: '29' }); bad({ gstPct: 'abc' }); bad({ tcsPct: '21' });
bad({ gstBasis: 'NET' });

// Text trimmed, CRLF normalised, capped.
const t = ok({ termsText: '  Line 1\r\nLine 2  ', address: 'x'.repeat(600) });
assert.equal(t.termsText, 'Line 1\nLine 2'); assert.equal(t.address.length, 500);
bad({ website: 'not a site' });
bad({ invoicePrefix: 'A B' });
bad({ emergencyPhone: 'call me' });
assert.equal(ok({ emergencyPhone: '+91 98765-43210' }).emergencyPhone, '+91 98765-43210');

console.log('business settings parser: all checks passed');
