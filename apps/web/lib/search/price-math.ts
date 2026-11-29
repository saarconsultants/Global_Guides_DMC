// Pure: per-product markups and the customer price estimate on the search screens (browser + server).

export type SearchProduct = 'HOTEL' | 'FLIGHT' | 'ACTIVITY' | 'TRANSFER';
const PRODUCTS: SearchProduct[] = ['HOTEL', 'FLIGHT', 'ACTIVITY', 'TRANSFER'];
const DEFAULT_MARKUP_PCT = 15;   // the agency column's own default

/** Product override when it is a sane percentage, else the agency default. Unreadable JSON = no overrides. */
export function sellMarkups(defaultPct: number | null | undefined, configJson: string | null | undefined): Record<SearchProduct, number> {
  const base = validPct(defaultPct) ?? DEFAULT_MARKUP_PCT;
  let overrides: Record<string, unknown> = {};
  try { overrides = configJson ? JSON.parse(configJson) : {}; } catch { /* unreadable: defaults */ }
  if (!overrides || typeof overrides !== 'object') overrides = {};
  return Object.fromEntries(PRODUCTS.map((p) => [p, validPct(overrides[p]) ?? base])) as Record<SearchProduct, number>;
}

function validPct(v: unknown): number | null {
  const n = typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) && n >= 0 && n <= 500 ? n : null;
}

/** Net paise with the markup on top, rounded to whole paise. */
export function withMarkup(netPaise: number | bigint, pct: number): number {
  return Math.round(Number(netPaise) * (1 + pct / 100));
}
