// Estimated platform commission (DECISIONS: reporting only; nothing is deducted from any wallet).
// Reads CommissionRule rows and writes CommissionEntry rows for a saved proposal. The maths is in
// lib/admin/commission-math.ts (pure, self-checked); product nets come from the same price helper
// that prices the proposal, so commission and quote always agree.

import type { Prisma } from '@prisma/client';
import { db } from './client';
import { itineraryPriceBreakdown } from '@/lib/itinerary/price';
import { commissionLines, type ProductNets } from '@/lib/admin/commission-math';
import { appliesToLabel } from '@/components/admin/commission-labels';
import { formatINR } from '@/lib/utils';

const json = <T,>(s: string | null | undefined, fallback: T): T => { try { return s ? (JSON.parse(s) as T) : fallback; } catch { return fallback; } };

export async function computeAndRecordCommissions(proposalId: string) {
  const p = await db.proposal.findUnique({ where: { id: proposalId }, include: { agency: { select: { visaFeePaise: true } } } });
  if (!p) return;
  const b = itineraryPriceBreakdown({
    destinations: json(p.destinations, []), days: json(p.days, []), visa: json(p.visa, []),
    flights: json(p.flights, undefined), intake: { rooms: json<{ rooms?: any[] }>(p.travelers, {}).rooms ?? [] } as any,
  }, { visaFeePaise: p.agency.visaFeePaise });
  const big = (n: number) => BigInt(Math.max(0, Math.round(n || 0)));
  const nets: ProductNets = { FLIGHT: big(b.flights), HOTEL: big(b.stays), TRANSFER: big(b.transfers), ACTIVITY: big(b.activities), VISA: big(b.visa), INSURANCE: 0n };
  const sell = p.pricePaise - p.gstPaise - p.tcsPaise;

  const rules = await db.commissionRule.findMany({ where: { active: true, OR: [{ agencyId: p.agencyId }, { agencyId: null }] } });
  const lines = commissionLines(rules, p.agencyId, nets, { netPaise: p.netCostPaise, markupPaise: p.markupPaise, sellPaise: sell > 0n ? sell : 0n });

  // Replace this proposal's entries in one step, so a failure or a double save never leaves half a set.
  await db.$transaction([
    db.commissionEntry.deleteMany({ where: { proposalId } }),
    db.commissionEntry.createMany({
      data: lines.map((l) => ({
        agencyId: p.agencyId, proposalId: p.id, productType: l.productType, basisPaise: l.basisPaise, amountPaise: l.amountPaise,
        note: `${l.rule.agencyId ? 'Agency' : 'Platform'} rule · ${l.rule.percent ?? 0}% of ${appliesToLabel(l.rule.appliesTo).toLowerCase()}${l.rule.flatPaise ? ` + ${formatINR(l.rule.flatPaise)} flat` : ''}`,
      })),
    }),
  ]);
}

// Estimated commission is reported for booked trips only: drafts, declined and replaced versions earn nothing.
export const BOOKED_ONLY = { proposal: { status: 'BOOKED' as const } };

export async function platformCommissionTotalPaise(opts: { from?: Date; to?: Date; agencyId?: string } = {}): Promise<bigint> {
  const where: Prisma.CommissionEntryWhereInput = { ...BOOKED_ONLY };
  if (opts.agencyId) where.agencyId = opts.agencyId;
  if (opts.from || opts.to) where.createdAt = { gte: opts.from, lte: opts.to };
  const r = await db.commissionEntry.aggregate({ where, _sum: { amountPaise: true } });
  return r._sum.amountPaise ?? 0n;
}

export async function listAllCommissions(opts: { where?: Prisma.CommissionEntryWhereInput; take?: number } = {}) {
  return db.commissionEntry.findMany({
    where: { ...opts.where, ...BOOKED_ONLY },
    orderBy: { createdAt: 'desc' },
    include: { agency: { select: { name: true, code: true } }, proposal: { select: { code: true, name: true, status: true } } },
    take: opts.take ?? 200,
  });
}
