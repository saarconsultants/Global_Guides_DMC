// Destination + season markup rules (Tier 5).
//
// An agency sets a default markup % (Agency.markupPct). On top of that, they can
// define override rules that apply when a trip's destination and/or travel date
// match — e.g. "Maldives in Dec–Jan → 22%", "all Europe → 18%".
//
// Rule precedence (most specific wins; the whole-trip order is at resolveTripMarkup below):
//   1. A rule constraining BOTH destination and date that matches  (score 3)
//   2. A rule constraining destination only that matches           (score 2)
//   3. A rule constraining date only that matches                  (score 1)
//   4. Agency default markupPct                                    (score 0)
// Ties break toward the narrower date window, then the rule's order in the list.

export interface MarkupRule {
  id: string;
  label?: string;
  destinations: string[];   // IATA city codes the rule applies to; [] = any destination
  start?: string;           // YYYY-MM-DD inclusive; omit for no lower bound
  end?: string;             // YYYY-MM-DD inclusive; omit for no upper bound
  markupPct: number;        // 0–100
}

export function parseMarkupRules(json: string | null | undefined): MarkupRule[] {
  if (!json) return [];
  try {
    const arr = JSON.parse(json);
    if (!Array.isArray(arr)) return [];
    return arr.filter(isValidRule);
  } catch {
    return [];
  }
}

export function isValidRule(r: any): r is MarkupRule {
  return (
    r &&
    typeof r === 'object' &&
    Array.isArray(r.destinations) &&
    r.destinations.every((d: any) => typeof d === 'string') &&
    typeof r.markupPct === 'number' &&
    r.markupPct >= 0 &&
    r.markupPct <= 100 &&
    (r.start === undefined || /^\d{4}-\d{2}-\d{2}$/.test(r.start)) &&
    (r.end === undefined || /^\d{4}-\d{2}-\d{2}$/.test(r.end))
  );
}

function dayNum(d: string | Date): number {
  const iso = typeof d === 'string' ? d.slice(0, 10) : d.toISOString().slice(0, 10);
  const [y, m, day] = iso.split('-').map(Number);
  return Date.UTC(y, (m ?? 1) - 1, day ?? 1) / 86_400_000;
}

interface MatchInput {
  rules: MarkupRule[];
  destinationCodes: string[];
  travelDate?: string | Date;
}

interface Resolution {
  pct: number;
  rule?: MarkupRule;        // the winning override, if any
  reason: string;           // human-readable, for the proposal note
}

/**
 * Resolve the trip-level markup % from destination/season rules, falling back to
 * `defaultPct` when nothing matches. Pure + deterministic (safe in server actions).
 */
export function resolveTripMarkupPct(defaultPct: number, input: MatchInput): Resolution {
  const dests = new Set(input.destinationCodes.map((c) => c.toUpperCase()));
  const travelDay = input.travelDate ? dayNum(input.travelDate) : undefined;

  let best: { score: number; span: number; rule: MarkupRule } | null = null;

  for (const rule of input.rules) {
    const constrainsDest = rule.destinations.length > 0;
    const constrainsDate = !!(rule.start || rule.end);

    // Destination gate
    if (constrainsDest && !rule.destinations.some((d) => dests.has(d.toUpperCase()))) continue;

    // Date gate
    if (constrainsDate) {
      if (travelDay === undefined) continue;
      if (rule.start && travelDay < dayNum(rule.start)) continue;
      if (rule.end && travelDay > dayNum(rule.end)) continue;
    }

    const score = (constrainsDest ? 2 : 0) + (constrainsDate ? 1 : 0);
    // Narrower window = more specific. Open-ended windows rank as widest.
    const span =
      rule.start && rule.end ? dayNum(rule.end) - dayNum(rule.start) : Number.MAX_SAFE_INTEGER;

    if (!best || score > best.score || (score === best.score && span < best.span)) {
      best = { score, span, rule };
    }
  }

  if (best) {
    const r = best.rule;
    const where = r.destinations.length ? r.destinations.join('/') : 'any destination';
    const when =
      r.start || r.end ? ` · ${r.start ?? '…'}→${r.end ?? '…'}` : '';
    return { pct: r.markupPct, rule: r, reason: `${r.label ? r.label + ' — ' : ''}${where}${when}` };
  }

  return { pct: defaultPct, reason: 'agency default' };
}

// ── Whole-trip markup (what saveProposal adds on top of the supplier net) ──────────────────────
//
// Precedence (DECISIONS.md "Markup precedence"):
//   1. A markup % the agent typed for this proposal       -> whole invoice
//   2. A matching destination/season rule (above)          -> whole invoice (replaces per-product)
//   3. Per-product overrides (Settings -> Sales)           -> each line at its product's %
//   4. Agency default markupPct                            -> lines with no product override
// Pure, integer basis-point math on paise (bigint), so browser preview and server agree exactly.

/** Product keys stored in markupConfigJson (Settings -> Sales). Insurance is no longer sold; an old INSURANCE key is ignored. */
export const PRODUCT_KEYS = ['FLIGHT', 'HOTEL', 'TRANSFER', 'ACTIVITY', 'VISA'] as const;
export type MarkupProduct = (typeof PRODUCT_KEYS)[number];
const PRODUCTS = PRODUCT_KEYS;

/** Agency.markupConfigJson -> per-product %. Unknown keys (e.g. the old INSURANCE) and bad values are dropped. */
export function parseProductMarkup(json: string | null | undefined): Partial<Record<MarkupProduct, number>> {
  if (!json) return {};
  try {
    const raw = JSON.parse(json);
    const out: Partial<Record<MarkupProduct, number>> = {};
    for (const k of PRODUCTS) {
      const v = raw?.[k];
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

/** Same as parseProductMarkup (Settings -> Sales reads it under this name). */
export const parseProductOverrides = parseProductMarkup;

/** Supplier-net paise per product line (lib/itinerary/price itineraryPriceBreakdown has these fields). */
export interface MarkupLines { stays: number; transfers: number; activities: number; flights: number; visa: number; own?: number }

export interface MarkupConfig {
  defaultPct: number;
  productPct: Partial<Record<MarkupProduct, number>>;
  rules: MarkupRule[];
}

export interface TripMarkup {
  markupPaise: bigint;
  /** Effective % of the whole net, one decimal (what to prefill and store as "this proposal's markup"). */
  pct: number;
  basis: 'proposal' | 'rule' | 'product' | 'default';
  reason: string;
}

const pctOf = (paise: number | bigint, pct: number) => (BigInt(paise) * BigInt(Math.round(pct * 100))) / 10000n;

export function resolveTripMarkup(cfg: MarkupConfig, trip: { lines: MarkupLines; destinationCodes: string[]; travelDate?: string | Date; overridePct?: number }): TripMarkup {
  const { lines } = trip;
  const net = lines.stays + lines.transfers + lines.activities + lines.flights + lines.visa + (lines.own ?? 0);
  const whole = (pct: number, basis: TripMarkup['basis'], reason: string): TripMarkup => ({ markupPaise: pctOf(net, pct), pct, basis, reason });

  const o = trip.overridePct;
  if (typeof o === 'number' && Number.isFinite(o) && o >= 0 && o <= 100) return whole(o, 'proposal', 'set on this proposal');

  const r = resolveTripMarkupPct(cfg.defaultPct, { rules: cfg.rules, destinationCodes: trip.destinationCodes, travelDate: trip.travelDate });
  if (r.rule) return whole(r.pct, 'rule', r.reason);

  const p = cfg.productPct;
  if (!PRODUCTS.some((k) => p[k] !== undefined)) return whole(cfg.defaultPct, 'default', 'agency default');
  const at = (k: MarkupProduct) => p[k] ?? cfg.defaultPct;
  const markupPaise = pctOf(lines.stays, at('HOTEL')) + pctOf(lines.transfers, at('TRANSFER')) + pctOf(lines.activities, at('ACTIVITY'))
    + pctOf(lines.flights, at('FLIGHT')) + pctOf(lines.visa, at('VISA')) + pctOf(lines.own ?? 0, cfg.defaultPct);
  const pct = net > 0 ? Math.round((Number(markupPaise) / net) * 1000) / 10 : cfg.defaultPct;
  return { markupPaise, pct, basis: 'product', reason: 'per-product markup' };
}
