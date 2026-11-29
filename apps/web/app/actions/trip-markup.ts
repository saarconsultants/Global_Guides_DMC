'use server';
import { requireAgency } from '@/lib/auth/ctx';
import { db } from '@/lib/db/client';
import { effectiveMarkupPct, parseMarkupRules, parseProductOverrides, resolveTripMarkupPct, type NetByProduct } from '@/lib/markup';

/**
 * The markup % the builder should pre-fill in "Save as proposal": a destination/season rule for this
 * trip, else the per-product % (Settings → Sales) blended over the trip's lines (`net`), else the
 * agency default. Same resolution saveProposal() uses when no override is given.
 */
export async function getTripMarkupPctAction(args: { destinationCodes: string[]; travelDate: string; net?: NetByProduct }): Promise<number> {
  const actor = await requireAgency();
  const agency = await db.agency.findUnique({
    where: { id: actor.agencyId },
    select: { markupPct: true, markupRulesJson: true, markupConfigJson: true },
  });
  const defaultPct = agency?.markupPct ?? 15;
  const rule = resolveTripMarkupPct(defaultPct, {
    rules: parseMarkupRules(agency?.markupRulesJson),
    destinationCodes: args.destinationCodes,
    travelDate: args.travelDate,
  });
  if (rule.rule || !args.net) return rule.pct;
  const n = args.net;
  const safe = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : 0);
  const net = { stays: safe(n.stays), transfers: safe(n.transfers), activities: safe(n.activities), flights: safe(n.flights), visa: safe(n.visa) };
  return effectiveMarkupPct(net, { defaultPct, overrides: parseProductOverrides(agency?.markupConfigJson) });
}
