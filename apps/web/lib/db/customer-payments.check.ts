// Self-check for customer online payments: the amount due, and that a payment reported twice
// (checkout + webhook, in parallel) credits the agency wallet once. Needs the local database.
// Run from apps/web: ../../node_modules/.bin/tsx lib/db/customer-payments.check.ts
import assert from 'node:assert';
import { db } from './client';
import { amountDue, creditCustomerPayment, parseDepositPaise } from './customer-payments';

(async () => {
  assert.equal(amountDue({ pricePaise: 10000n, paidPaise: 0n, depositPaise: null }), 10000n);
  assert.equal(amountDue({ pricePaise: 10000n, paidPaise: 0n, depositPaise: 3000n }), 3000n);
  assert.equal(amountDue({ pricePaise: 10000n, paidPaise: 3000n, depositPaise: 3000n }), 7000n);
  assert.equal(amountDue({ pricePaise: 10000n, paidPaise: 1000n, depositPaise: 3000n }), 2000n);
  assert.equal(amountDue({ pricePaise: 10000n, paidPaise: 12000n, depositPaise: null }), 0n);
  assert.equal(amountDue({ pricePaise: 10000n, paidPaise: 0n, depositPaise: 15000n }), 10000n, 'a deposit above the price is ignored');

  // The agent's deposit field.
  assert.deepEqual(parseDepositPaise('', 10000n), { ok: true, depositPaise: null }, 'blank = full price');
  assert.deepEqual(parseDepositPaise('₹ 25.50', 10000n), { ok: true, depositPaise: 2550n });
  assert.deepEqual(parseDepositPaise('1,00', 1000000n), { ok: true, depositPaise: 10000n });
  assert.equal(parseDepositPaise('100', 10000n).ok, false, 'not below the price');
  assert.equal(parseDepositPaise('-5', 10000n).ok, false);
  assert.equal(parseDepositPaise('12.345', 1000000n).ok, false);

  const tag = `paycheck${Date.now()}`;
  const agency = await db.agency.create({ data: { name: tag, code: tag.slice(-10).toUpperCase(), slug: tag } });
  try {
    const p = await db.proposal.create({ data: { code: tag, agencyId: agency.id, name: 'Pay trip', travelDate: new Date(), nationality: 'IN', travelers: '{}', destinations: '[]', days: '[]', visa: '[]', insurance: '{}', pricePaise: 10000n, pricePerAdultPaise: 0n, shareToken: tag, status: 'ACCEPTED', depositPaise: 3000n } });
    await db.customerPayment.create({ data: { orderId: `order_${tag}`, proposalId: p.id, agencyId: agency.id, amountPaise: 3000n } });
    const rs = await Promise.all([creditCustomerPayment(`order_${tag}`, `pay_${tag}`), creditCustomerPayment(`order_${tag}`, `pay_${tag}`)]);
    assert.equal(rs.filter((r) => r?.credited).length, 1, 'credited once');
    assert.equal((await db.agency.findUniqueOrThrow({ where: { id: agency.id } })).walletPaise, 3000n);
    assert.equal((await db.proposal.findUniqueOrThrow({ where: { id: p.id } })).paidPaise, 3000n);
    const txn = await db.walletTxn.findFirstOrThrow({ where: { agencyId: agency.id } });
    assert.equal(txn.note, `Customer payment for ${tag}`);
    assert.equal(await creditCustomerPayment('order_unknown', 'pay_x'), null);
  } finally {
    await db.idempotencyKey.deleteMany({ where: { key: `custpay:order_${tag}` } });
    await db.walletTxn.deleteMany({ where: { agencyId: agency.id } });
    await db.customerPayment.deleteMany({ where: { agencyId: agency.id } });
    await db.notification.deleteMany({ where: { agencyId: agency.id } });
    await db.emailLog.deleteMany({ where: { agencyId: agency.id } });
    await db.proposal.deleteMany({ where: { agencyId: agency.id } });
    await db.agency.delete({ where: { id: agency.id } });
    await db.$disconnect();
  }
  console.log('customer-payments.check: all assertions passed');
})().catch((e) => { console.error(e); process.exit(1); });
