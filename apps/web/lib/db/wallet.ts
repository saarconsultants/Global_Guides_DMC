import { db } from './client';
import { requireAgency } from '@/lib/auth/ctx';

export async function getWalletBalance(): Promise<bigint> {
  // The (request-cached) actor lookup already reads the agency's wallet column.
  const actor = await requireAgency();
  return actor.agency?.walletPaise ?? 0n;
}

/** The credit limit: how far below zero this agency's wallet may go. */
export async function getCreditLimit(): Promise<bigint> {
  const actor = await requireAgency();
  return actor.agency?.creditLimitPaise ?? 0n;
}

export async function listWalletTxns(opts: { from?: Date; to?: Date } = {}) {
  const actor = await requireAgency();
  return db.walletTxn.findMany({
    where: {
      agencyId: actor.agencyId,
      ...(opts.from || opts.to ? { createdAt: { gte: opts.from, lte: opts.to } } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: 500,
  });
}
