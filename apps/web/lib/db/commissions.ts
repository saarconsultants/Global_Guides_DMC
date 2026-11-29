// Commission engine. Reads CommissionRule rows (agency-specific > platform default)
// and writes CommissionEntry rows for a saved proposal.
//
// Pricing model:
//   - We approximate per-product spend by category from the Itinerary JSON.
//   - Until adapters return real cost lines, we treat TOTAL category-spend as the basis.
//   - For each product category, the most specific active rule wins.

import { db } from './client';
import type { Day } from '@/lib/itinerary/types';

type Category = 'FLIGHT' | 'HOTEL' | 'TRANSFER' | 'ACTIVITY' | 'VISA' | 'INSURANCE' | 'INVOICE_TOTAL';

interface SpendBreakdown { FLIGHT: bigint; HOTEL: bigint; TRANSFER: bigint; ACTIVITY: bigint; VISA: bigint; INSURANCE: bigint; INVOICE_TOTAL: bigint; }

function spendBreakdownFromProposal(p: { destinations: string; days: string; visa: string; insurance: string; netCostPaise: bigint; flights: string | null }): SpendBreakdown {
  const dests = JSON.parse(p.destinations) as any[];
  const days  = JSON.parse(p.days) as Day[];
  const visa  = JSON.parse(p.visa) as any[];
  const ins   = JSON.parse(p.insurance) as any;
  const flights = p.flights ? JSON.parse(p.flights) : null;

  let hotel = 0;
  for (const d of dests) if (d.stay) hotel += (d.stay.hotel.pricePerNightPaise ?? 0) * (d.nights ?? 0);

  let transfer = 0, activity = 0;
  for (const day of days) {
    for (const inc of day.inclusions ?? []) {
      if (inc.kind === 'transfer') transfer += inc.transfer?.pricePaise ?? 0;
    }
    for (const slot of ['morning','afternoon','evening'] as const) {
      const a = (day as any)[slot]; if (a?.pricePaise) activity += a.pricePaise;
    }
  }

  const visaTotal = (visa ?? []).reduce((s, v) => s + (v.included ? (v.pricePaise ?? 0) : 0), 0);
  const insuranceTotal = ins?.included ? (ins.pricePaise ?? 0) : 0;
  const flightTotal = (flights?.totalPaise ?? 0) + (flights?.return?.totalPaise ?? 0);
  const total = Number(p.netCostPaise);   // net; the rule's appliesTo scales it (see commissionBasis)

  return {
    FLIGHT:        BigInt(Math.round(flightTotal)),
    HOTEL:         BigInt(Math.round(hotel)),
    TRANSFER:      BigInt(Math.round(transfer)),
    ACTIVITY:      BigInt(Math.round(activity)),
    VISA:          BigInt(Math.round(visaTotal)),
    INSURANCE:     BigInt(Math.round(insuranceTotal)),
    INVOICE_TOTAL: BigInt(Math.round(total)),
  };
}

type Rule = { id: string; agencyId: string | null; productType: string; percent: number | null; flatPaise: bigint | null; updatedAt: Date };

/** Per product: the agency's own rule beats the platform default; among duplicates the most recently edited wins. */
export function pickRules<R extends Rule>(rules: R[], agencyId: string): Map<string, R> {
  const best = new Map<string, R>();
  const rank = (r: Rule) => (r.agencyId === agencyId ? 1 : 0);
  for (const r of rules) {
    if (r.agencyId !== agencyId && r.agencyId !== null) continue;
    const cur = best.get(r.productType);
    if (!cur || rank(r) > rank(cur) || (rank(r) === rank(cur) && r.updatedAt > cur.updatedAt)) best.set(r.productType, r);
  }
  return best;
}

export async function computeAndRecordCommissions(proposalId: string) {
  const p = await db.proposal.findUnique({ where: { id: proposalId } });
  if (!p) return;
  const breakdown = spendBreakdownFromProposal(p);
  // One read for every rule that can apply, then one transaction: 3 round trips instead of up to 23.
  const rules = pickRules(await db.commissionRule.findMany({ where: { active: true, OR: [{ agencyId: p.agencyId }, { agencyId: null }] } }), p.agencyId);

  const cats: Category[] = ['FLIGHT', 'HOTEL', 'TRANSFER', 'ACTIVITY', 'VISA', 'INSURANCE', 'INVOICE_TOTAL'];
  const rows = [];
  for (const cat of cats) {
    const rule = rules.get(cat);
    if (!rule) continue;
    // The rule's % applies to the net spend, the agency's markup on it, or the customer total.
    const basis = commissionBasis(breakdown[cat], rule.appliesTo, p);
    if (basis === 0n && !rule.flatPaise) continue;
    let amount = 0n;
    if (rule.percent) amount += BigInt(Math.round(Number(basis) * (rule.percent / 100)));
    if (rule.flatPaise) amount += BigInt(rule.flatPaise);
    if (amount === 0n) continue;
    rows.push({
      agencyId: p.agencyId, proposalId: p.id, productType: cat,
      basisPaise: basis, amountPaise: amount,
      note: `Rule ${rule.id} · ${rule.percent ?? 0}%${rule.flatPaise ? ` + flat ${rule.flatPaise}` : ''}`,
    });
  }
  // Replace the proposal's entries atomically (re-saves stay idempotent).
  await db.$transaction([
    db.commissionEntry.deleteMany({ where: { proposalId } }),
    db.commissionEntry.createMany({ data: rows }),
  ]);
}

/**
 * Scales a category's net spend to what the rule applies to (integer paise; 0 when the trip has no net).
 * TOTAL is the customer price before GST/TCS (taxes are not the agency's or the platform's revenue).
 */
export function commissionBasis(netBasis: bigint, appliesTo: string, p: { netCostPaise: bigint; markupPaise: bigint }): bigint {
  if (appliesTo !== 'MARKUP' && appliesTo !== 'TOTAL') return netBasis;
  if (p.netCostPaise <= 0n) return 0n;
  return (netBasis * (appliesTo === 'MARKUP' ? p.markupPaise : p.netCostPaise + p.markupPaise)) / p.netCostPaise;
}

// Estimated commission is reported for booked trips only: drafts, declined and replaced versions earn nothing.
const BOOKED_ONLY = { proposal: { status: 'BOOKED' } };

export async function platformCommissionTotalPaise(opts: { from?: Date; to?: Date; agencyId?: string } = {}): Promise<bigint> {
  const where: any = { ...BOOKED_ONLY };
  if (opts.agencyId) where.agencyId = opts.agencyId;
  if (opts.from || opts.to) where.createdAt = { gte: opts.from, lte: opts.to };
  const rows = await db.commissionEntry.findMany({ where, select: { amountPaise: true } });
  return rows.reduce((s, r) => s + r.amountPaise, 0n);
}

export async function listAllCommissions(opts: { take?: number } = {}) {
  return db.commissionEntry.findMany({
    where: BOOKED_ONLY,
    orderBy: { createdAt: 'desc' },
    include: { agency: { select: { name: true, code: true } }, proposal: { select: { code: true, name: true } } },
    take: opts.take ?? 200,
  });
}
