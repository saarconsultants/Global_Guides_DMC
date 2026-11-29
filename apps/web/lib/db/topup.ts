// Crediting an online wallet top-up exactly once, however many times it is reported
// (the browser's callback and the gateway's webhook can both arrive, in any order).
// The agency owners are told (bell + email) when the money lands.

import { db } from './client';
import { claimOnce } from './idempotency';
import { emitNotification } from './notifications';
import { notifyStaff } from '@/lib/email/notify';
import { formatInr } from '@/lib/format';

export async function creditTopup(orderId: string, paymentId: string): Promise<{ credited: boolean; amountPaise: bigint; agencyId: string } | null> {
  const topup = await db.walletTopup.findUnique({ where: { orderId } });
  if (!topup) return null;
  const balance = await db.$transaction(async (tx) => {
    // The claim: only one caller flips CREATED → PAID (and the key guards against any other path).
    const claim = await tx.walletTopup.updateMany({ where: { orderId, status: 'CREATED' }, data: { status: 'PAID', paymentId, paidAt: new Date() } });
    if (claim.count === 0 || !(await claimOnce(tx, `topup:${orderId}`))) return null;
    const a = await tx.agency.update({ where: { id: topup.agencyId }, data: { walletPaise: { increment: topup.amountPaise } }, select: { walletPaise: true } });
    await tx.walletTxn.create({ data: { agencyId: topup.agencyId, type: 'CREDIT', amountPaise: topup.amountPaise, ref: paymentId, note: 'Online top-up', createdById: topup.createdById } });
    return a.walletPaise;
  });
  if (balance !== null) {
    await emitNotification({ agencyId: topup.agencyId, kind: 'WALLET_CREDITED', title: `Wallet credited with ${formatInr(topup.amountPaise)}`, body: `Online top-up · payment ${paymentId}`, href: '/statement' });
    await notifyStaff({ agencyId: topup.agencyId, template: 'wallet_credited', data: { amountPaise: topup.amountPaise, reference: paymentId, balancePaise: balance, href: '/statement' } });
  }
  return { credited: balance !== null, amountPaise: topup.amountPaise, agencyId: topup.agencyId };
}
