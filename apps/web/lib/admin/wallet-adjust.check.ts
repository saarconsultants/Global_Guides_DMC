// Self-check for admin wallet adjustments. Run: cd apps/web && ../../node_modules/.bin/tsx lib/admin/wallet-adjust.check.ts
import assert from 'node:assert';
import { parseRupeesToPaise, checkWalletAdjust, formatRupeesExact, LARGE_ADJUST_PAISE } from './wallet-adjust';

// Normal amounts, including the round figures the old step=500 input refused.
assert.equal(parseRupeesToPaise('5000'), 5_000_00n);
assert.equal(parseRupeesToPaise('10,000'), 10_000_00n);
assert.equal(parseRupeesToPaise('₹ 5,00,000'), 5_00_000_00n);
assert.equal(parseRupeesToPaise('Rs. 2500'), 2_500_00n);
assert.equal(parseRupeesToPaise('1250.5'), 1_250_50n);
assert.equal(parseRupeesToPaise('1250.05'), 1_250_05n);
assert.equal(parseRupeesToPaise('1'), 100n);
// Refused: empty, zero, negative, letters, too many decimals, exponent.
for (const bad of ['', '0', '0.00', '-500', 'abc', '12.345', '1e5', '5000abc', '.5']) assert.equal(parseRupeesToPaise(bad), null, bad);

// Type, note and caps.
const ok = checkWalletAdjust({ type: 'CREDIT', amount: '5,000', note: 'NEFT UTR 1234' });
assert.ok(ok.ok && ok.delta === 5_000_00n && !ok.large);
const debit = checkWalletAdjust({ type: 'DEBIT', amount: '700', note: 'Reverse duplicate credit' });
assert.ok(debit.ok && debit.delta === -700_00n);
assert.equal(checkWalletAdjust({ type: 'GIFT', amount: '5', note: 'x y z' }).ok, false);
assert.equal(checkWalletAdjust({ type: 'CREDIT', amount: '5000', note: '' }).ok, false);
assert.equal(checkWalletAdjust({ type: 'CREDIT', amount: '1,00,00,001', note: 'too big' }).ok, false);

// Exactly Rs 5,00,000 needs no second confirmation; one paisa more does.
const edge = checkWalletAdjust({ type: 'CREDIT', amount: '500000', note: 'bank transfer' });
assert.ok(edge.ok && !edge.large && edge.paise === LARGE_ADJUST_PAISE);
const big = checkWalletAdjust({ type: 'CREDIT', amount: '500000.01', note: 'bank transfer' });
assert.ok(!big.ok && big.needsSecondConfirm);
const bigOk = checkWalletAdjust({ type: 'CREDIT', amount: '500000.01', note: 'bank transfer', confirmLarge: true });
assert.ok(bigOk.ok && bigOk.large);

// Exact display with Indian grouping.
assert.equal(formatRupeesExact(5_00_000_00n), '₹5,00,000');
assert.equal(formatRupeesExact(1_00_00_000_00n), '₹1,00,00,000');
assert.equal(formatRupeesExact(1_250_50n), '₹1,250.50');
assert.equal(formatRupeesExact(999n), '₹9.99');
assert.equal(formatRupeesExact(-700_00n), '-₹700');

console.log('wallet-adjust: all checks passed');
