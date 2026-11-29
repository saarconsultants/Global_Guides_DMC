// Self-check for booking money rules: status, refund caps, the remainder, and that parallel refunds of
// one item pay once. Needs the local database (creates and removes its own agency, proposal, booking).
// Run from apps/web: ../../node_modules/.bin/tsx lib/bookings/settle.check.ts
import assert from 'node:assert';
import { db } from '../db/client';
import { bookingStatusOf, refundRoom, remainderPaise, feesKept, refundBase, pnrsOf, changeSupplierItems, feeChanged, costChangeOf } from './settle';
import { chargedFor, notChargedLines } from './confirm';
import type { SupplierItem } from './confirm';

const hb = (status: SupplierItem['status'], netPaise: number, extra: Partial<SupplierItem> = {}): SupplierItem =>
  ({ supplier: 'HOTELBEDS', status, cityName: 'Dubai', hotelId: 'HB-1', hotelName: `Hotel ${netPaise}`, address: '', checkIn: '2026-12-01', checkOut: '2026-12-03', netPaise, ...extra }) as SupplierItem;

(async () => {
  // Status from items.
  assert.equal(bookingStatusOf([hb('CONFIRMED', 1), hb('PENDING', 1)]), 'PENDING');
  assert.equal(bookingStatusOf([hb('CONFIRMED', 1), hb('FAILED', 1)]), 'CONFIRMED');
  assert.equal(bookingStatusOf([hb('CANCELLED', 1), hb('FAILED', 1)]), 'CANCELLED');
  assert.equal(pnrsOf([hb('CONFIRMED', 1, { reference: 'A' }), hb('CANCELLED', 1, { reference: 'B' })]), 'A');

  // Caps and the remainder.
  assert.equal(refundRoom(100n, 30n), 70n);
  assert.equal(refundRoom(100n, 130n), 0n);
  assert.equal(remainderPaise(1000n, 600n, 100), 300n);
  assert.equal(remainderPaise(1000n, 950n, 100), 0n);
  assert.equal(feesKept([hb('CANCELLED', 500, { cancellation: { at: '', feePaise: 120, refundPaise: 380 } }), hb('FAILED', 300)]), 120);
  assert.equal(refundBase({ netPaise: 900, chargedPaise: 1000 }), 1000);
  assert.equal(refundBase({ netPaise: 900 }), 900);
  assert.equal(chargedFor({ netPaise: 900, quotedPaise: 1000 }), 900, 'a price fall is passed on');
  // Fee checked again on confirm.
  assert.equal(feeChanged(undefined, 500, 0), null, 'no preview figure: go ahead');
  assert.equal(feeChanged(500, 500, 0), null);
  assert.equal(feeChanged(600, 500, 0), null, 'a lower fee goes ahead');
  assert.equal(feeChanged(0, 500, 300)?.feePaise, 500, 'a higher fee stops the cancel');
  assert.equal(chargedFor({ netPaise: 1100, quotedPaise: 1000 }), 1100);
  assert.equal(costChangeOf([hb('CANCELLED', 1, { chargedPaise: 700, quotedPaise: 600 }), hb('FAILED', 1, { chargedPaise: 250, quotedPaise: 300 }), hb('CANCELLED', 1, { chargedPaise: 0 })]), 50, 'rise and fall net off; rows without a quote count 0');
  assert.deepEqual(notChargedLines({ flights: { segments: [{ fromIATA: 'DEL', toIATA: 'DXB' } as any], totalPaise: 1, cabin: 'ECONOMY' as any, return: { segments: [{ fromIATA: 'DXB', toIATA: 'DEL' } as any], totalPaise: 1, cabin: 'ECONOMY' as any } } as any, visa: [{ country: 'UAE', countryCode: 'AE', description: '', included: true }] }), ['Flight DEL → DXB', 'Return flight DXB → DEL', 'Visa for UAE']);

  // Database: parallel refunds of one item pay once; full cancellation returns the rest and releases the trip.
  const tag = `selfcheck${Date.now()}`;
  const agency = await db.agency.create({ data: { name: tag, code: tag.slice(-10).toUpperCase(), slug: tag, walletPaise: 0n } });
  try {
    const proposal = await db.proposal.create({ data: { code: tag, agencyId: agency.id, name: 'Check trip', travelDate: new Date(), nationality: 'IN', travelers: '{}', destinations: '[]', days: '[]', visa: '[]', insurance: '{}', pricePaise: 0n, pricePerAdultPaise: 0n, shareToken: tag, status: 'BOOKED', netCostPaise: 1100n, markupPaise: 200n } });
    // R1 rose 100 at booking (confirm moved netCostPaise 1000 → 1100); a full cancellation undoes that.
    const items = [hb('CONFIRMED', 600, { reference: 'R1', chargedPaise: 700, quotedPaise: 600 }), hb('CONFIRMED', 300, { reference: 'R2', chargedPaise: 300, quotedPaise: 300 })];
    // Paid 1100: 100 more than the items were charged (e.g. a stored price above the live total).
    const booking = await db.booking.create({ data: { agencyId: agency.id, proposalId: proposal.id, paidPaise: 1100n, status: 'CONFIRMED', supplierJson: JSON.stringify(items) } });

    const cancel = (ref: string, fee: number) => changeSupplierItems(booking.id, agency.id, (fresh) => {
      const e = fresh.find((h) => h.reference === ref);
      if (!e || e.status !== 'CONFIRMED') return null;
      e.status = 'CANCELLED';
      e.cancellation = { at: new Date().toISOString(), feePaise: fee, refundPaise: 0 };
      return { refunds: [{ item: e, amountPaise: refundBase(e) - fee, note: 'check' }] };
    });
    const results = await Promise.all([cancel('R1', 50), cancel('R1', 50), cancel('R1', 50)]);
    assert.equal(results.filter(Boolean).length, 1, 'only one parallel cancel wins');
    let b = await db.booking.findUniqueOrThrow({ where: { id: booking.id } });
    assert.equal(b.refundedPaise, 650n);
    assert.equal(b.status, 'CONFIRMED');
    assert.equal((await db.agency.findUniqueOrThrow({ where: { id: agency.id } })).walletPaise, 650n);

    const last = await cancel('R2', 0);
    assert.ok(last?.released, 'last cancel releases the trip');
    b = await db.booking.findUniqueOrThrow({ where: { id: booking.id } });
    // 1100 paid − 50 fee kept = 1050 back in total: 650 + 300 + 100 remainder.
    assert.equal(b.refundedPaise, 1050n);
    assert.equal(b.status, 'CANCELLED');
    assert.ok(b.refundedPaise <= b.paidPaise);
    assert.equal((await db.agency.findUniqueOrThrow({ where: { id: agency.id } })).walletPaise, 1050n);
    const released = await db.proposal.findUniqueOrThrow({ where: { id: proposal.id } });
    assert.equal(released.status, 'ACCEPTED');
    assert.equal(released.netCostPaise, 1000n, 'cost back to the quoted figure, so a re-booking does not add the rise twice');
    assert.equal(released.markupPaise, 300n);
    assert.equal(await cancel('R2', 0), null, 'a repeat does nothing');
    assert.equal((await db.agency.findUniqueOrThrow({ where: { id: agency.id } })).walletPaise, 1050n);

    // Test booking: paid nothing, so nothing is ever refunded.
    const tb = await db.booking.create({ data: { agencyId: agency.id, proposalId: proposal.id, paidPaise: 0n, isTest: true, status: 'CONFIRMED', supplierJson: JSON.stringify([hb('CONFIRMED', 500, { reference: 'T1', chargedPaise: 0 })]) } });
    const tr = await changeSupplierItems(tb.id, agency.id, (fresh) => { const e = fresh[0]!; e.status = 'CANCELLED'; return { refunds: [{ item: e, amountPaise: 500, note: 'check' }] }; });
    assert.equal(tr?.refundedPaise, 0);
    assert.equal((await db.agency.findUniqueOrThrow({ where: { id: agency.id } })).walletPaise, 1050n);
  } finally {
    for (const b of await db.booking.findMany({ where: { agencyId: agency.id }, select: { id: true } })) await db.idempotencyKey.deleteMany({ where: { key: { startsWith: `refund:${b.id}:` } } });
    await db.walletTxn.deleteMany({ where: { agencyId: agency.id } });
    await db.booking.deleteMany({ where: { agencyId: agency.id } });
    await db.proposal.deleteMany({ where: { agencyId: agency.id } });
    await db.notification.deleteMany({ where: { agencyId: agency.id } });
    await db.agency.delete({ where: { id: agency.id } });
    await db.$disconnect();
  }
  console.log('settle.check: all assertions passed');
})().catch((e) => { console.error(e); process.exit(1); });
