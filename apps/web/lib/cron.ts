// Vercel scheduled jobs call GET /api/cron/* with "Authorization: Bearer <CRON_SECRET>".
// proxy.ts lets /api/cron/ through unsigned, so every cron route must call this first.
import { timingSafeEqual } from 'node:crypto';

/** True only when CRON_SECRET is set and the request carries it; no secret configured = the jobs are off. */
export function cronAuthorised(req: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const got = Buffer.from(req.headers.get('authorization') ?? ''), want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}
