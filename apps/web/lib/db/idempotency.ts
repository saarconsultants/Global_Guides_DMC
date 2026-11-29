// At-most-once money movements. Call inside the same $transaction as the wallet write:
//
//   await db.$transaction(async (tx) => {
//     if (!(await claimOnce(tx, `refund:${bookingId}:${supplier}:${reference}`))) return;   // already paid
//     await tx.agency.update({ where: { id: agencyId }, data: { walletPaise: { increment: amount } } });
//     await tx.walletTxn.create({ data: { agencyId, type: 'REFUND', amountPaise: amount, bookingId, ... } });
//   });
//
// Uses INSERT ... ON CONFLICT DO NOTHING (createMany skipDuplicates), so a duplicate never aborts the transaction.

import type { Prisma } from '@prisma/client';
import { db } from './client';

/** True the first time `key` is claimed, false on every later claim. */
export async function claimOnce(tx: Prisma.TransactionClient | typeof db, key: string): Promise<boolean> {
  const r = await tx.idempotencyKey.createMany({ data: [{ key }], skipDuplicates: true });
  return r.count === 1;
}
