// Destination + season markup rules (Tier 5).
//
// An agency sets a default markup % (Agency.markupPct). On top of that, they can
// define override rules that apply when a trip's destination and/or travel date
// match — e.g. "Maldives in Dec–Jan → 22%", "all Europe → 18%".
//
// Precedence (most specific wins):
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

// ── Per-product markup (Settings › Sales "Per-product overrides", Agency.markupConfigJson) ──
//
// Precedence (DECISIONS.md): a matching destination/season rule sets one % for the whole trip;
// otherwise each product uses its own override, else the agency default. A % typed in the Save
// dialog ("whole invoice") replaces both, and is handled by the caller.

/** Product keys stored in markupConfigJson. Insurance is no longer sold; an old INSURANCE key is ignored. */
export const PRODUCT_KEYS = ['FLIGHT', 'HOTEL', 'TRANSFER', 'ACTIVITY', 'VISA'] as const;
export type ProductKey = (typeof PRODUCT_KEYS)[number];
export type ProductOverrides = Partial<Record<ProductKey, number>>;

export function parseProductOverrides(json: string | null | undefined): ProductOverrides {
  if (!json) return {};
  try {
    const o = JSON.parse(json);
    const out: ProductOverrides = {};
    for (const k of PRODUCT_KEYS) if (typeof o?.[k] === 'number' && o[k] >= 0 && o[k] <= 100) out[k] = o[k];
    return out;
  } catch { return {}; }
}

/** Supplier-net paise by product (same buckets as lib/itinerary/price.ts itineraryPriceBreakdown). */
export interface NetByProduct { stays: number; transfers: number; activities: number; flights: number; visa: number }

const BUCKET: Record<ProductKey, keyof NetByProduct> = { HOTEL: 'stays', TRANSFER: 'transfers', ACTIVITY: 'activities', FLIGHT: 'flights', VISA: 'visa' };

/** Basis points of a percentage (12.5% -> 1250): integer money maths, no float round-trip. */
const bp = (pct: number) => BigInt(Math.round(pct * 100));

/**
 * The agency's markup on a trip in paise, from its settings:
 * `tripPct` (a matching destination/season rule) applies to the whole net; with no rule, each product
 * uses its override or `defaultPct`. Each product's share is floored, like the single-% formula.
 */
export function tripMarkupPaise(net: NetByProduct, opts: { defaultPct: number; overrides: ProductOverrides; tripPct?: number }): bigint {
  const total = BigInt(net.stays + net.transfers + net.activities + net.flights + net.visa);
  if (opts.tripPct !== undefined) return (total * bp(opts.tripPct)) / 10000n;
  let markup = 0n;
  for (const k of PRODUCT_KEYS) markup += (BigInt(net[BUCKET[k]]) * bp(opts.overrides[k] ?? opts.defaultPct)) / 10000n;
  return markup;
}

/** The single % that gives the same markup as tripMarkupPaise (2 decimals), for the Save dialog's prefill. */
export function effectiveMarkupPct(net: NetByProduct, opts: { defaultPct: number; overrides: ProductOverrides; tripPct?: number }): number {
  if (opts.tripPct !== undefined) return opts.tripPct;
  const total = net.stays + net.transfers + net.activities + net.flights + net.visa;
  if (total <= 0) return opts.defaultPct;
  return Math.round((Number(tripMarkupPaise(net, opts)) / total) * 10000) / 100;
}
