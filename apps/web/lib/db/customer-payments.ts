// Customer online payment for an accepted proposal (Razorpay, behind razorpayEnabled()).
// The money is collected in the platform's Razorpay account and credited to the agency wallet
// exactly once, however it is reported (checkout callback and webhook can both arrive).

import { db } from './client';
import { claimOnce } from './idempotency';
import { emitNotification } from './notifications';
import { notifyStaff } from '@/lib/email/notify';
import { formatInr } from '@/lib/format';

/** What the customer pays now (paise): the deposit until it is covered, then the rest of the price. Never negative. */
export function amountDue(p: { pricePaise: bigint; paidPaise: bigint; depositPaise: bigint | null }): bigint {
  const target = p.depositPaise != null && p.depositPaise > 0n && p.paidPaise < p.depositPaise && p.depositPaise < p.pricePaise ? p.depositPaise : p.pricePaise;
  const due = target - p.paidPaise;
  return due > 0n ? due : 0n;
}

/** Statuses in which the customer may pay online: accepted (and still accepted once the agent books it). */
export const PAYABLE = ['ACCEPTED', 'BOOKED'];

export async function creditCustomerPayment(orderId: string, paymentId: string): Promise<{ credited: boolean } | null> {
  const cp = await db.customerPayment.findUnique({ where: { orderId }, include: { proposal: { select: { id: true, code: true, name: true, pricePaise: true, ownerUserId: true, lead: { select: { customerName: true } } } } } });
  if (!cp) return null;
  const paidSoFar = await db.$transaction(async (tx) => {
    const claim = await tx.customerPayment.updateMany({ where: { orderId, status: 'CREATED' }, data: { status: 'PAID', paymentId, paidAt: new Date() } });
    if (claim.count === 0 || !(await claimOnce(tx, `custpay:${orderId}`))) return null;
    await tx.agency.update({ where: { id: cp.agencyId }, data: { walletPaise: { increment: cp.amountPaise } } });
    await tx.walletTxn.create({ data: { agencyId: cp.agencyId, type: 'CREDIT', amountPaise: cp.amountPaise, ref: paymentId, note: `Customer payment for ${cp.proposal.code}` } });
    const p = await tx.proposal.update({ where: { id: cp.proposalId }, data: { paidPaise: { increment: cp.amountPaise } }, select: { paidPaise: true } });
    return p.paidPaise;
  });
  if (paidSoFar === null) return { credited: false };
  const customerName = cp.proposal.lead?.customerName ?? 'Your customer';
  await emitNotification({
    agencyId: cp.agencyId, userId: cp.proposal.ownerUserId, kind: 'PROPOSAL_PAID', href: '/statement',
    title: `${customerName} paid ${formatInr(cp.amountPaise)} for ${cp.proposal.code}`,
    body: `Paid so far ${formatInr(paidSoFar)} of ${formatInr(cp.proposal.pricePaise)}. Added to your wallet.`,
  });
  await notifyStaff({ agencyId: cp.agencyId, userId: cp.proposal.ownerUserId, template: 'proposal_paid', data: { code: cp.proposal.code, customerName, amountPaise: cp.amountPaise, paidSoFarPaise: paidSoFar, totalPaise: cp.proposal.pricePaise, href: '/statement' } });
  return { credited: true };
}
