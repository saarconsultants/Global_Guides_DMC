// Platform commission maths (DECISIONS: reporting only, shown as "Estimated commission"; nothing is
// deducted from any wallet). Pure, so it can be self-checked without a database.
//
// Rules:
// - The most specific active rule wins per product: the agency's own rule, else the platform default.
// - A "Whole invoice" rule replaces the per-product rules for that agency (no double counting).
// - appliesTo picks the basis. Whole invoice: NET = supplier net, MARKUP = agency markup,
//   TOTAL = selling price before GST/TCS. Per product: NET = that product's net; MARKUP and TOTAL
//   take that product's share of the trip's markup / selling price (share = product net / trip net).
// - A product the trip does not contain earns nothing (not even a flat fee).
// - percent is applied with 3-decimal precision and rounded half up to the paisa.

export type Category = 'FLIGHT' | 'HOTEL' | 'TRANSFER' | 'ACTIVITY' | 'VISA' | 'INSURANCE' | 'INVOICE_TOTAL';
export const PRODUCT_CATEGORIES: Category[] = ['FLIGHT', 'HOTEL', 'TRANSFER', 'ACTIVITY', 'VISA', 'INSURANCE'];

export interface RuleLike { id: string; agencyId: string | null; productType: string; percent: number | null; flatPaise: bigint | null; appliesTo: string; active: boolean; createdAt?: Date; updatedAt?: Date }
export interface TripMoney { netPaise: bigint; markupPaise: bigint; sellPaise: bigint }
export type ProductNets = Record<Exclude<Category, 'INVOICE_TOTAL'>, bigint>;
export interface CommissionLine { productType: Category; basisPaise: bigint; amountPaise: bigint; rule: RuleLike }

/** Agency rule over platform rule; among equals the most recently edited wins, so duplicates resolve the same way every time. */
export function pickRule(rules: RuleLike[], agencyId: string, cat: Category): RuleLike | null {
  const t = (r: RuleLike) => (r.updatedAt ?? r.createdAt)?.getTime() ?? 0;
  const live = rules.filter((r) => r.active && r.productType === cat).sort((a, b) => t(b) - t(a));
  return live.find((r) => r.agencyId === agencyId) ?? live.find((r) => r.agencyId == null) ?? null;
}

export function percentOf(basis: bigint, percent: number): bigint {
  if (!Number.isFinite(percent) || percent <= 0 || basis <= 0n) return 0n;
  return (basis * BigInt(Math.round(percent * 1000)) + 50_000n) / 100_000n;
}

function share(part: bigint, whole: bigint, of: bigint): bigint {
  return whole > 0n ? (part * of + whole / 2n) / whole : 0n;
}

export function commissionLines(rules: RuleLike[], agencyId: string, nets: ProductNets, trip: TripMoney): CommissionLine[] {
  const lines: CommissionLine[] = [];
  const amount = (rule: RuleLike, basis: bigint) => percentOf(basis, rule.percent ?? 0) + (rule.flatPaise && rule.flatPaise > 0n ? rule.flatPaise : 0n);

  const invoiceRule = pickRule(rules, agencyId, 'INVOICE_TOTAL');
  if (invoiceRule) {
    const basis = invoiceRule.appliesTo === 'NET' ? trip.netPaise : invoiceRule.appliesTo === 'MARKUP' ? trip.markupPaise : trip.sellPaise;
    const amt = basis > 0n ? amount(invoiceRule, basis) : 0n;
    if (amt > 0n) lines.push({ productType: 'INVOICE_TOTAL', basisPaise: basis, amountPaise: amt, rule: invoiceRule });
    return lines;
  }

  const tripNet = trip.netPaise > 0n ? trip.netPaise : Object.values(nets).reduce((s, v) => s + v, 0n);
  for (const cat of PRODUCT_CATEGORIES) {
    const net = nets[cat as keyof ProductNets] ?? 0n;
    if (net <= 0n) continue;
    const rule = pickRule(rules, agencyId, cat);
    if (!rule) continue;
    const basis = rule.appliesTo === 'MARKUP' ? share(net, tripNet, trip.markupPaise) : rule.appliesTo === 'TOTAL' ? share(net, tripNet, trip.sellPaise) : net;
    const amt = basis > 0n ? amount(rule, basis) : 0n;
    if (amt > 0n) lines.push({ productType: cat, basisPaise: basis, amountPaise: amt, rule });
  }
  return lines;
}

// ── Revenue ledger filters (page, CSV export) ──
export const REVENUE_RANGES = [
  { key: '7', label: 'Last 7 days' },
  { key: '30', label: 'Last 30 days' },
  { key: '90', label: 'Last 90 days' },
  { key: '365', label: 'Last 12 months' },
  { key: 'all', label: 'All time' },
] as const;
const CATS = new Set<string>([...PRODUCT_CATEGORIES, 'INVOICE_TOTAL']);

/** Whitelists the query string: unknown days fall back to 30, unknown product is dropped, agency id kept only if id-shaped. */
export function revenueFilter(sp: { days?: string | null; agency?: string | null; product?: string | null }, now = new Date()) {
  const days = REVENUE_RANGES.some((r) => r.key === sp.days) ? (sp.days as string) : '30';
  const agency = sp.agency && /^[a-z0-9]{1,40}$/i.test(sp.agency) ? sp.agency : undefined;
  const product = sp.product && CATS.has(sp.product) ? sp.product : undefined;
  const since = days === 'all' ? undefined : new Date(now.getTime() - Number(days) * 86_400_000);
  const where = { ...(since ? { createdAt: { gte: since } } : {}), ...(agency ? { agencyId: agency } : {}), ...(product ? { productType: product } : {}) };
  const params = new URLSearchParams({ days });
  if (agency) params.set('agency', agency);
  if (product) params.set('product', product);
  return { days, agency, product, since, where, query: params.toString() };
}
