// Customer online payment for an accepted proposal (Razorpay, behind razorpayEnabled()).
// The money is collected in the platform's Razorpay account and credited to the agency wallet
// exactly once, however it is reported (checkout callback and webhook can both arrive).

import { db } from './client';
import { claimOnce } from './idempotency';
import { emitNotification } from './notifications';
import { notifyPlatform, notifyStaff } from '@/lib/email/notify';
import { formatInr } from '@/lib/format';

/** What the customer pays now (paise): the deposit until it is covered, then the rest of the price. Never negative. */
export function amountDue(p: { pricePaise: bigint; paidPaise: bigint; depositPaise: bigint | null }): bigint {
  const target = p.depositPaise != null && p.depositPaise > 0n && p.paidPaise < p.depositPaise && p.depositPaise < p.pricePaise ? p.depositPaise : p.pricePaise;
  const due = target - p.paidPaise;
  return due > 0n ? due : 0n;
}

/**
 * The agent's deposit field ("25,000", "₹ 25000.50", blank = collect the full price) -> paise.
 * A deposit must be below the trip price. Pure.
 */
export function parseDepositPaise(text: string, pricePaise: bigint): { ok: true; depositPaise: bigint | null } | { ok: false; error: string } {
  const t = String(text ?? '').replace(/[₹,\s]/g, '');
  if (!t) return { ok: true, depositPaise: null };
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return { ok: false, error: 'Enter the deposit in rupees, for example 25000.' };
  const [whole, frac = ''] = t.split('.');
  const paise = BigInt(whole!) * 100n + BigInt((frac + '00').slice(0, 2));
  if (paise < 100n) return { ok: false, error: 'The deposit must be at least ₹1. Leave it blank to collect the full price.' };
  if (paise >= pricePaise) return { ok: false, error: 'The deposit must be less than the trip price. Leave it blank to collect the full price.' };
  return { ok: true, depositPaise: paise };
}

/** Statuses in which the customer may pay online: accepted (and still accepted once the agent books it). */
export const PAYABLE = ['ACCEPTED', 'BOOKED'];

/** A payment still open for this proposal (made in the last 30 minutes): Pay now reuses it instead of starting a second one. */
export const OPEN_ORDER_MS = 30 * 60_000;

export async function creditCustomerPayment(orderId: string, paymentId: string): Promise<{ credited: boolean } | null> {
  const cp = await db.customerPayment.findUnique({ where: { orderId }, include: { proposal: { select: { lead: { select: { customerName: true } } } } } });
  if (!cp) return null;
  const p = await db.$transaction(async (tx) => {
    const claim = await tx.customerPayment.updateMany({ where: { orderId, status: 'CREATED' }, data: { status: 'PAID', paymentId, paidAt: new Date() } });
    if (claim.count === 0 || !(await claimOnce(tx, `custpay:${orderId}`))) return null;
    // A payment started before the agent revised the proposal counts towards the latest version.
    let target = cp.proposalId;
    for (let i = 0; i < 20; i++) {
      const next = (await tx.proposal.findUnique({ where: { id: target }, select: { supersededById: true } }))?.supersededById;
      if (!next) break;
      target = next;
    }
    const p = await tx.proposal.update({ where: { id: target }, data: { paidPaise: { increment: cp.amountPaise } }, select: { code: true, pricePaise: true, paidPaise: true, ownerUserId: true } });
    await tx.agency.update({ where: { id: cp.agencyId }, data: { walletPaise: { increment: cp.amountPaise } } });
    await tx.walletTxn.create({ data: { agencyId: cp.agencyId, type: 'CREDIT', amountPaise: cp.amountPaise, ref: paymentId, note: `Customer payment for ${p.code}` } });
    return p;
  });
  if (p === null) return { credited: false };
  const customerName = cp.proposal.lead?.customerName ?? 'Your customer';
  // The money has arrived, so it is credited; paying more than the price means a refund is owed.
  const over = p.paidPaise - p.pricePaise;
  await emitNotification({
    agencyId: cp.agencyId, userId: p.ownerUserId, kind: 'PROPOSAL_PAID', href: '/proposals',
    title: `${customerName} paid ${formatInr(cp.amountPaise)} for ${p.code}`,
    body: `Paid so far ${formatInr(p.paidPaise)} of ${formatInr(p.pricePaise)}. Added to the agency wallet.${over > 0n ? ` The customer has paid ${formatInr(over)} more than the price: refund it to them.` : ''}`,
  });
  await notifyStaff({ agencyId: cp.agencyId, userId: p.ownerUserId, template: 'proposal_paid', data: { code: p.code, customerName, amountPaise: cp.amountPaise, paidSoFarPaise: p.paidPaise, totalPaise: p.pricePaise, href: '/proposals' } });
  if (over > 0n) await notifyPlatform(`Customer overpaid · ${p.code}`, `Agency ${cp.agencyId}: proposal ${p.code} has been paid ${formatInr(p.paidPaise)} against a price of ${formatInr(p.pricePaise)} (latest payment ${paymentId}). ${formatInr(over)} is due back to the customer.`);
  return { credited: true };
}
