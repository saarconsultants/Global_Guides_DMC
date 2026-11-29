// Admin console audit trail (AdminAuditLog): who did what, to which agency, for how much, and why.
//
//   const actor = await requireSuperAdmin();
//   await adminAudit(actor, { action: 'wallet.credit', agencyId, amountPaise, reason: note });
//
// Pass `tx` to write inside the same transaction as the change.

import type { Prisma } from '@prisma/client';
import { db } from './client';

export async function adminAudit(
  actor: { userId: string; email?: string },
  e: { action: string; agencyId?: string | null; amountPaise?: bigint | null; reason?: string | null; meta?: unknown },
  tx: Prisma.TransactionClient | typeof db = db,
): Promise<void> {
  await tx.adminAuditLog.create({
    data: {
      actorId: actor.userId, actorEmail: actor.email ?? null, agencyId: e.agencyId ?? null, action: e.action,
      amountPaise: e.amountPaise ?? null, reason: e.reason?.slice(0, 2000) ?? null,
      meta: e.meta === undefined ? null : JSON.stringify(e.meta),
    },
  });
}
