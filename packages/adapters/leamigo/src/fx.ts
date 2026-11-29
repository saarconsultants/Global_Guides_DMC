// Currency → INR for Leamigo quotes.
//
// Leamigo operators span countries, so a quote can arrive in any supplier
// currency. Rules:
//   • ECB-published currencies: live rates from frankfurter.dev (INR base),
//     cached 12h. When a refresh fails the last good rates are kept; with none
//     yet, the env/built-in fallback (set on the high side: over-quote, never under).
//   • Gulf currencies with a hard USD peg (not published by the ECB): derived
//     from the live USD rate and the fixed peg.
//   • Anything else: NO rate, unless FX_EXTRA_INR fills that gap (never overrides a
//     live rate). Otherwise the caller drops that option rather than guess.
//     (The Hotelbeds converter assumes EUR for unknowns; for an AED quote that
//     would overstate the price ~4x, so it is deliberately not reused here.)

const USD_PEGS: Record<string, number> = {
  // units of currency per 1 USD — fixed central-bank pegs
  AED: 3.6725, SAR: 3.75, QAR: 3.64, OMR: 0.3845, BHD: 0.376, JOD: 0.709,
};

const CACHE_MS = 12 * 60 * 60 * 1000;
let cache: { at: number; inrPer: Record<string, number> } | null = null;
let inflight: Promise<Record<string, number>> | null = null;
let failedAt = 0;
const RETRY_AFTER_FAIL_MS = 5 * 60_000;   // after a failed refresh, don't make every search wait 5s again

function fallback(): Record<string, number> {
  const usd = parseFloat(process.env.LEAMIGO_FX_USD_INR || process.env.HOTELBEDS_FX_USD_INR || '95');
  const eur = parseFloat(process.env.LEAMIGO_FX_EUR_INR || process.env.HOTELBEDS_FX_EUR_INR || '104');
  return withPegs({ INR: 1, USD: usd, EUR: eur });
}

/** FX_EXTRA_INR: JSON of INR per 1 unit, e.g. {"VND":0.0035}. Fills gaps only. */
export function extraRates(raw = process.env.FX_EXTRA_INR): Record<string, number> {
  try {
    const out: Record<string, number> = {};
    for (const [cur, v] of Object.entries(JSON.parse(raw || '{}') as Record<string, unknown>)) if (Number(v) > 0) out[cur.toUpperCase()] = Number(v);
    return out;
  } catch { return {}; }
}

function withPegs(inrPer: Record<string, number>): Record<string, number> {
  const usd = inrPer.USD;
  if (usd) for (const [cur, perUsd] of Object.entries(USD_PEGS)) inrPer[cur] = usd / perUsd;
  for (const [cur, v] of Object.entries(extraRates())) if (!inrPer[cur]) inrPer[cur] = v;
  return inrPer;
}

async function fetchLive(): Promise<Record<string, number>> {
  const res = await fetch('https://api.frankfurter.dev/v1/latest?from=INR', { signal: AbortSignal.timeout(5_000) });
  if (!res.ok) throw new Error(`FX HTTP ${res.status}`);
  const json = (await res.json()) as { rates?: Record<string, number> };
  const inrPer: Record<string, number> = { INR: 1 };
  for (const [cur, perInr] of Object.entries(json.rates ?? {})) if (perInr > 0) inrPer[cur] = 1 / perInr;
  if (!inrPer.USD) throw new Error('FX response missing USD');
  return withPegs(inrPer);
}

/** Map of currency → INR per 1 unit. */
export async function inrRates(): Promise<Record<string, number>> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.inrPer;
  if (Date.now() - failedAt < RETRY_AFTER_FAIL_MS) return cache?.inrPer ?? fallback();
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const inrPer = await fetchLive();
      cache = { at: Date.now(), inrPer };
      failedAt = 0;
      return inrPer;
    } catch (e) {
      failedAt = Date.now();
      console.error(`[leamigo:fx] live rates unavailable, using ${cache ? 'last good rates' : 'fallback rates'}:`, (e as Error)?.message ?? e);
      return cache?.inrPer ?? fallback();
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/** FX_BUFFER_PCT (0–20, default 0; same rule as apps/web lib/flags fxBufferPct): a cushion on every foreign-currency conversion (DECISIONS: FX). */
export const fxBuffer = (): number => { const n = Number(process.env.FX_BUFFER_PCT ?? 0); return 1 + (Number.isFinite(n) ? Math.min(20, Math.max(0, n)) : 0) / 100; };

/**
 * Minor units in `currency` (with the supplier-given decimal precision) → INR
 * paise, plus the FX cushion. Returns null when the currency has no known rate.
 */
export function minorToInrPaise(rates: Record<string, number>, amountMinor: number, currency: string, precision: number): number | null {
  const rate = rates[currency?.toUpperCase?.() ?? ''];
  if (!rate || !Number.isFinite(amountMinor)) return null;
  const major = amountMinor / Math.pow(10, Number.isFinite(precision) ? precision : 2);
  return Math.round(major * rate * (currency.toUpperCase() === 'INR' ? 1 : fxBuffer()) * 100);
}

/** For the health check: where the rates in use came from. */
export function fxState(): 'live' | 'stale' | 'fallback' {
  if (!cache) return 'fallback';
  return Date.now() - cache.at < CACHE_MS && !failedAt ? 'live' : 'stale';
}
