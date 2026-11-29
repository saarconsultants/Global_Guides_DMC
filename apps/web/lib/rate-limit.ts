// DB-backed fixed-window rate limiter (table RateLimit). Server-only; works across serverless instances.
//
//   const r = await hit(`login:email:${email}`, 10, 15 * 60);
//   if (!r.ok) return { ok: false, error: `Too many tries. Try again in ${Math.ceil(r.retryAfterSec / 60)} minutes.` };
//
// windowSec must be at most 1 day: housekeeping drops rows whose window started over 2 days ago.
// Key convention: "<what>:<by>:<value>", e.g. "login:ip:1.2.3.4", "lead:agency:<id>", "ai:agency:<id>".

import { db } from '@/lib/db/client';

export interface HitResult { ok: boolean; count: number; retryAfterSec: number }

/** Counts one attempt for `key` in the current window of `windowSec` seconds. ok = count <= limit. */
export async function hit(key: string, limit: number, windowSec: number): Promise<HitResult> {
  const ms = Math.max(1, Math.floor(windowSec)) * 1000;
  const now = Date.now();
  const windowStart = new Date(Math.floor(now / ms) * ms);
  // One atomic statement: a new window resets the count, the same window increments it.
  const rows = await db.$queryRaw<Array<{ count: number }>>`
    INSERT INTO "RateLimit" ("key", "windowStart", "count") VALUES (${key}, ${windowStart}, 1)
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN "RateLimit"."windowStart" = EXCLUDED."windowStart" THEN "RateLimit"."count" + 1 ELSE 1 END,
      "windowStart" = EXCLUDED."windowStart"
    RETURNING "count"`;
  const count = Number(rows[0]?.count ?? 1);
  if (Math.random() < 0.01) void db.rateLimit.deleteMany({ where: { windowStart: { lt: new Date(now - 2 * 86_400_000) } } }).catch(() => {});   // housekeeping
  const ok = count <= limit;
  return { ok, count, retryAfterSec: ok ? 0 : Math.ceil((windowStart.getTime() + ms - now) / 1000) };
}

/** Clears a key, e.g. after a successful sign-in. */
export async function resetHits(key: string): Promise<void> {
  await db.rateLimit.deleteMany({ where: { key } });
}

/**
 * The caller's IP from a Request or Headers (route handlers: `clientIp(req)`; server actions:
 * `clientIp(await headers())`). Uses the first x-forwarded-for entry (Vercel sets it), else x-real-ip.
 * Returns 'unknown' when absent or malformed, so limits still apply to a shared bucket.
 */
export function clientIp(source: Request | Pick<Headers, 'get'>): string {
  // Test for .get, not 'headers' in source: next/headers' ReadonlyHeaders has its own internal `headers` field.
  const h = typeof (source as Pick<Headers, 'get'>).get === 'function' ? (source as Pick<Headers, 'get'>) : (source as Request).headers;
  const first = (h.get('x-forwarded-for') ?? '').split(',')[0]?.trim() || h.get('x-real-ip')?.trim() || '';
  return /^[0-9a-fA-F:.]{3,45}$/.test(first) ? first : 'unknown';
}
