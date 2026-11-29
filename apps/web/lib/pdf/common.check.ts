// Self-check for the pure PDF helpers and the tax-invoice numbers (no DB, no network).
// Run: cd apps/web && ../../node_modules/.bin/tsx lib/pdf/common.check.ts
import assert from 'node:assert/strict';
import { coverFirstName, flyerPricePaise, gstSplit, inkFor, invoiceNumber, isOverseasTrip, onColor, pdfFileName, pdfText, printableName, quoteValidUntil, indicative, INK } from './common';
import { pdfLogoUrl } from './logo';
import { isSafeImageUrl as isPublicHttpUrl } from '@/lib/safe-url';
import { buildInvoiceSnapshot, invoiceAmounts, invoiceAvailable } from './invoice-data';

// Names
assert.equal(coverFirstName('Rohit Mehra'), 'Rohit');
assert.equal(coverFirstName('Mr. Sharma'), 'Sharma');
assert.equal(coverFirstName('Dr Anita Desai'), 'Anita');
assert.equal(coverFirstName('Unknown customer'), '');
assert.equal(coverFirstName('राहुल शर्मा'), '');
assert.equal(coverFirstName('  '), '');
assert.equal(printableName('Rohit & Priya Mehta'), 'Rohit & Priya Mehta');
assert.equal(printableName('unknown'), '');
assert.equal(printableName('José Müller'), 'José Müller');

// File names are plain ASCII
assert.equal(pdfFileName('Voucher', 'Rohit Mehra', 'GG-91004'), 'Voucher-Rohit-Mehra-GG-91004.pdf');
assert.equal(pdfFileName('Hôtel Barrière · 7N', null, ''), 'Hotel-Barriere-7N.pdf');
assert.equal(pdfFileName(), 'document.pdf');
assert.match(pdfFileName('a'.repeat(200)), /^a{60}\.pdf$/);

// Glyph-safe text
assert.equal(pdfText('₹500 city fee'), 'INR 500 city fee');
assert.equal(pdfText('CDG → Hotel'), 'CDG to Hotel');
assert.equal(pdfText('Zürich – “quoted”'), 'Zürich – “quoted”');

// Colours: brand colour as text only when dark enough; readable text on a band
assert.equal(inkFor('#630909'), '#630909');
assert.equal(inkFor('#FFE600'), INK);
assert.equal(inkFor('#22C55E'), INK);   // mid green is too light on white
assert.equal(inkFor('nope'), INK);
assert.equal(onColor('#630909'), '#FFFFFF');
assert.equal(onColor('#FFE600'), INK);
assert.equal(onColor('#F59E0B'), INK);

// Indicative (sample-priced) lines
assert.equal(indicative.hotel({ id: 'HB-1067' }), false);
assert.equal(indicative.hotel({ id: 'US-9' }), false);
assert.equal(indicative.hotel({ id: 'par-mercure' }), true);
assert.equal(indicative.transfer({ id: 'LM-1' }), false);
assert.equal(indicative.transfer({ id: 'LMR-1' }), false);
assert.equal(indicative.transfer({ id: 'tx_PAR_arr_1' }), true);
assert.equal(indicative.activity({ id: 'ACT-9' }), false);   // Hotelbeds activity: a real price
assert.equal(indicative.activity({ id: 'LMA-5' }), false);
assert.equal(indicative.activity({ id: 'act-1' }), true);

// Logo / SSRF guard
assert.equal(isPublicHttpUrl('https://cdn.example.com/logo.png'), true);
for (const bad of ['http://localhost/x.png', 'http://127.0.0.1/x.png', 'http://[::1]/x.png', 'http://10.0.0.5/x', 'http://169.254.169.254/latest', 'http://intranet/x.png', 'http://db.internal/x', 'file:///etc/passwd', 'ftp://x.com/a']) assert.equal(isPublicHttpUrl(bad), false, bad);
assert.equal(pdfLogoUrl('/brand/ggdmc-logo.svg', 'https://app.x'), 'https://app.x/brand/ggdmc-logo.png');
assert.equal(pdfLogoUrl('https://x.com/logo.svg', 'https://app.x'), null);
assert.equal(pdfLogoUrl('http://169.254.169.254/logo.png', 'https://app.x'), null);
assert.equal(pdfLogoUrl('https://cdn.x.com/logo.png', 'https://app.x'), 'https://cdn.x.com/logo.png');

// Quote validity
const created = new Date('2026-09-02T10:00:00Z');
assert.equal(quoteValidUntil({ createdAt: created }, 7).toISOString(), '2026-09-09T10:00:00.000Z');
assert.equal(quoteValidUntil({ createdAt: created, validUntil: new Date('2026-09-30T00:00:00Z') }, 7).toISOString(), '2026-09-30T00:00:00.000Z');

// Flyer price: starting price plus markup (default, or a matching destination rule)
assert.equal(flyerPricePaise(100000n, { markupPct: 15 }, ['PAR']), 115000);
assert.equal(flyerPricePaise(100000n, { markupPct: 12.5 }, ['PAR']), 112500);
assert.equal(flyerPricePaise(100000n, { markupPct: 15, markupRulesJson: JSON.stringify([{ destinations: ['MLE'], markupPct: 20 }]) }, ['MLE']), 120000);
assert.equal(flyerPricePaise(0n, { markupPct: 15 }, ['PAR']), 0);

// Tax invoice
assert.equal(invoiceNumber(null, 7), 'INV-0007');
assert.equal(invoiceNumber('GGD/26-27/', 12345), 'GGD/26-27/12345');
assert.deepEqual(gstSplit(1001, '27', null), { cgst: 500, sgst: 501, igst: 0 });
assert.deepEqual(gstSplit(1001, '27', '27'), { cgst: 500, sgst: 501, igst: 0 });
assert.deepEqual(gstSplit(1001, '27', '29'), { cgst: 0, sgst: 0, igst: 1001 });
assert.deepEqual(gstSplit(1001, null, '29'), { cgst: 0, sgst: 0, igst: 1001 });
assert.equal(invoiceAvailable({ gstin: '27ABCDE1234F1Z5', gstPct: 5 }), true);
assert.equal(invoiceAvailable({ gstin: '27ABCDE1234F1Z5', gstPct: 0 }), false);
assert.equal(invoiceAvailable({ gstin: ' ', gstPct: 5 }), false);
assert.equal(isOverseasTrip(['PAR']), true);
assert.equal(isOverseasTrip(['ZZZ']), true);   // unknown city counts as overseas

const overseas = JSON.stringify([{ cityCode: 'PAR' }]);
// Quote saved before tax was on: tax added on top of the quoted price.
let m = invoiceAmounts({ pricePaise: 100000n, netCostPaise: 80000n, gstPaise: 0n, tcsPaise: 0n, taxJson: null, destinations: overseas }, { gstPct: 5, gstBasis: 'TOTAL', tcsPct: 5 });
assert.deepEqual([m.sell, m.taxable, m.gst, m.tcs, m.total], [100000, 100000, 5000, 5250, 110250]);
m = invoiceAmounts({ pricePaise: 100000n, netCostPaise: 80000n, gstPaise: 0n, tcsPaise: 0n, taxJson: null, destinations: overseas }, { gstPct: 18, gstBasis: 'MARKUP', tcsPct: 0 });
assert.deepEqual([m.sell, m.taxable, m.gst, m.tcs, m.total], [100000, 20000, 3600, 0, 103600]);
// Quote that stored its tax (inside the price): exactly those amounts, total = quoted price.
m = invoiceAmounts({ pricePaise: 110250n, netCostPaise: 80000n, gstPaise: 5000n, tcsPaise: 5250n, taxJson: JSON.stringify({ gstPct: 5, gstBasis: 'TOTAL', tcsPct: 5 }), destinations: overseas }, { gstPct: 18, gstBasis: 'MARKUP', tcsPct: 0 });
assert.deepEqual([m.sell, m.taxable, m.gst, m.tcs, m.total, m.gstPct], [100000, 100000, 5000, 5250, 110250, 5]);

const snap = buildInvoiceSnapshot(
  { code: 'GG-1', name: 'Paris 5N', travelDate: new Date('2026-12-10T00:00:00Z'), pricePaise: 100000n, netCostPaise: 80000n, gstPaise: 0n, tcsPaise: 0n, taxJson: null,
    travelers: JSON.stringify({ rooms: [{ adults: 2, children: 1 }] }), destinations: overseas, lead: { customerName: 'Rohit Mehra', customerGstin: '29AAACM1234A1Z2', billingName: 'Mehra Exports' } },
  { name: 'Wandermark', legalName: 'Wandermark Travels Pvt Ltd', gstin: '27ABCDE1234F1Z5', gstPct: 5, gstBasis: 'TOTAL', tcsPct: 5 },
  { number: 'INV-0001', issuedAt: new Date('2026-11-29T05:00:00Z') });
assert.equal(snap.seller.name, 'Wandermark Travels Pvt Ltd');
assert.equal(snap.seller.stateCode, '27');
assert.equal(snap.buyer.name, 'Mehra Exports');
assert.equal(snap.placeOfSupply, '29');
assert.equal(snap.igstPaise, 5000);
assert.equal(snap.cgstPaise + snap.sgstPaise, 0);
assert.equal(snap.travellers, '2 adults + 1 child');
assert.equal(snap.sellPaise + snap.gstPaise + snap.tcsPaise, snap.totalPaise);

console.log('pdf common checks passed');
