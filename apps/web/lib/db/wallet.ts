import { db } from './client';
import { requireAgency } from '@/lib/auth/ctx';
import { todayIST } from '@/lib/format';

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

/** A ledger row's effect on the wallet: DEBIT takes money out, every other type puts it in. */
export const signedPaise = (t: { type: string; amountPaise: bigint }) => (t.type === 'DEBIT' ? -t.amountPaise : t.amountPaise);

/**
 * Running balances for rows listed newest first, given the balance right after the newest row.
 * Pure (see wallet.check.ts). Every wallet write records its WalletTxn in the same transaction,
 * so walking back from the balance is exact.
 */
export function withBalances<T extends { type: string; amountPaise: bigint }>(rowsNewestFirst: T[], closingPaise: bigint): { rows: Array<T & { balanceAfterPaise: bigint }>; openingPaise: bigint } {
  let running = closingPaise;
  const rows = rowsNewestFirst.map((r) => {
    const out = { ...r, balanceAfterPaise: running };
    running -= signedPaise(r);
    return out;
  });
  return { rows, openingPaise: running };
}

export const STATEMENT_PAGE_ROWS = 500;

/**
 * The agency's statement for a date range (either end optional): rows newest first, each with the
 * balance after it, plus the opening and closing balance of the range. `take: null` = every row (CSV).
 */
export async function walletStatement(opts: { from?: Date; to?: Date; take?: number | null } = {}) {
  const actor = await requireAgency();
  const agencyId = actor.agencyId;
  const range = opts.from || opts.to ? { createdAt: { ...(opts.from && { gte: opts.from }), ...(opts.to && { lte: opts.to }) } } : {};
  const take = opts.take === undefined ? STATEMENT_PAGE_ROWS : opts.take;
  const [list, later] = await Promise.all([
    db.walletTxn.findMany({ where: { agencyId, ...range }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], ...(take === null ? {} : { take }) }),
    // Movements after the range end, to work back from today's balance to the range's closing one.
    opts.to ? db.walletTxn.groupBy({ by: ['type'], where: { agencyId, createdAt: { gt: opts.to } }, _sum: { amountPaise: true } }) : Promise.resolve([]),
  ]);
  const closingPaise = (actor.agency?.walletPaise ?? 0n) - later.reduce((s, g) => s + signedPaise({ type: g.type, amountPaise: g._sum.amountPaise ?? 0n }), 0n);
  const { rows, openingPaise } = withBalances(list, closingPaise);
  // A capped list does not reach back to the range start, so its opening figure is not the range's.
  const complete = take === null || list.length < take;
  return { rows, closingPaise, openingPaise: complete ? openingPaise : null, complete };
}

/** How many wallet movements this calendar month (India time). */
export async function walletTxnsThisMonth(): Promise<number> {
  const actor = await requireAgency();
  return db.walletTxn.count({ where: { agencyId: actor.agencyId, createdAt: { gte: new Date(`${todayIST().slice(0, 7)}-01T00:00:00+05:30`) } } });
}

/** "2026-11-01" -> start (or end) of that day in India; null for anything else. */
export function istDay(s: string | undefined, end = false): Date | undefined {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return undefined;
  const d = new Date(`${s}T${end ? '23:59:59.999' : '00:00:00'}+05:30`);
  return Number.isNaN(d.getTime()) ? undefined : d;
}
