// Live FX rates for converting Hotelbeds prices (EUR/USD) to INR.
//
// Source: frankfurter.dev — free, no API key, ECB daily rates.
// Cached for 12h in-process. When a refresh fails the last good rates are kept;
// with none yet, env-configured rates (HOTELBEDS_FX_EUR_INR / HOTELBEDS_FX_USD_INR)
// or built-in ones set on the high side (over-quote, never under).

export interface Rates { eurInr: number; usdInr: number }

const FALLBACK = (): Rates => ({
  eurInr: parseFloat(process.env.HOTELBEDS_FX_EUR_INR || '104'),
  usdInr: parseFloat(process.env.HOTELBEDS_FX_USD_INR || '95'),
});

const CACHE_MS = 12 * 60 * 60 * 1000;
let cache: { at: number; rates: Rates } | null = null;
let inflight: Promise<Rates> | null = null;
let failedAt = 0;
const RETRY_AFTER_FAIL_MS = 5 * 60_000;   // after a failed refresh, don't make every search wait 5s again

async function fetchLive(): Promise<Rates> {
  // EUR base → INR + USD; derive USD→INR = eurInr / eurUsd.
  const res = await fetch('https://api.frankfurter.dev/v1/latest?from=EUR&to=INR,USD', {
    signal: AbortSignal.timeout(5_000),
  });
  if (!res.ok) throw new Error(`FX HTTP ${res.status}`);
  const json = (await res.json()) as { rates?: { INR?: number; USD?: number } };
  const eurInr = json.rates?.INR;
  const eurUsd = json.rates?.USD;
  if (!eurInr || !eurUsd) throw new Error('FX response missing rates');
  return { eurInr, usdInr: eurInr / eurUsd };
}

export async function getRates(): Promise<Rates> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.rates;
  if (Date.now() - failedAt < RETRY_AFTER_FAIL_MS) return cache?.rates ?? FALLBACK();
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const rates = await fetchLive();
      cache = { at: Date.now(), rates };
      failedAt = 0;
      return rates;
    } catch (e) {
      failedAt = Date.now();
      console.error(`[hotelbeds:fx] live fetch failed, using ${cache ? 'last good rates' : 'fallback rates'}:`, (e as Error)?.message ?? e);
      return cache?.rates ?? FALLBACK();
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/** FX_BUFFER_PCT (0–20, default 0; same rule as apps/web lib/flags fxBufferPct): a cushion on every foreign-currency conversion (DECISIONS: FX). */
export const fxBuffer = (): number => { const n = Number(process.env.FX_BUFFER_PCT ?? 0); return 1 + (Number.isFinite(n) ? Math.min(20, Math.max(0, n)) : 0) / 100; };

// Convert a supplier amount to INR paise using the given (already-fetched) rates, plus the FX cushion.
// Hotelbeds quotes in the account's contract currency (EUR/USD). Anything else is refused rather
// than guessed: if the account currency ever changes, add its rate here.
export function toInrPaiseWith(rates: Rates, amount: number, currency: string): number {
  const rate =
    currency === 'EUR' ? rates.eurInr :
    currency === 'USD' ? rates.usdInr :
    currency === 'INR' ? 1 :
    0;
  if (!rate) throw new Error(`Hotelbeds quoted in a currency we cannot convert (${currency}).`);
  return Math.round(amount * rate * (currency === 'INR' ? 1 : fxBuffer()) * 100);
}
