import { NextResponse } from 'next/server';
import { errSummary } from '@/lib/observability';
import { timingSafeEqual } from 'node:crypto';
import { db } from '@/lib/db/client';
import { getActor } from '@/lib/auth/ctx';
import { inventoryStatus } from '@/lib/inventory-status';
import { probeApi } from '@/lib/inventory-probe';
import { supplierIsTest } from '@/lib/flags';
import { fxState } from '@gg/leamigo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// GET /api/health → 200 { ok: true } if the app and database are up, 503 if not. That is all the
// public sees (uptime monitors, Vercel).
// Detail (environment, commit, which suppliers are connected and whether they are test systems,
// FX source, DB latency) needs a SUPER_ADMIN session or the header x-health-key = HEALTH_KEY.
// With detail, ?check=1 also asks each supplier whether it accepts our key (cached ~5 min, so this
// can't be used to hammer them). Yes/no and status code only.

function keyOk(req: Request): boolean {
  const want = process.env.HEALTH_KEY;
  if (!want) return false;
  const a = Buffer.from(req.headers.get('x-health-key') ?? '');
  const b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function canSeeDetail(req: Request): Promise<boolean> {
  if (keyOk(req)) return true;
  try { return (await getActor())?.role === 'SUPER_ADMIN'; } catch { return false; }
}

const env = (test: boolean) => (test ? 'test' : 'production');

export async function GET(req: Request) {
  let dbLatencyMs: number;
  try {
    const t0 = Date.now();
    await db.$queryRaw`SELECT 1`;
    dbLatencyMs = Date.now() - t0;
  } catch (e) {
    console.error('[health] db', errSummary(e));
    return NextResponse.json({ ok: false, error: 'Database unreachable' }, { status: 503 });
  }

  const time = new Date().toISOString();
  if (!(await canSeeDetail(req))) return NextResponse.json({ ok: true, time });

  const apis = inventoryStatus();
  let suppliers: Record<string, { ok: boolean; status: number | null; env: string }> | undefined;
  if (new URL(req.url).searchParams.get('check')) {
    const [leamigo, flights, unifystays, ai] = await Promise.all([probeApi('leamigo'), probeApi('flights'), probeApi('unifystays'), probeApi('ai')]);
    suppliers = {
      leamigo: { ok: !!leamigo.reachable, status: leamigo.status ?? null, env: env(supplierIsTest('LEAMIGO')) },
      unifystays: { ok: !!unifystays.reachable, status: unifystays.status ?? null, env: env(supplierIsTest('UNIFYSTAYS')) },
      // In proxy mode the address is the proxy, so the Tripjack host behind it can't be seen from here.
      flights: { ok: !!flights.reachable, status: flights.status ?? null, env: process.env.TRIPJACK_PROXY_TOKEN ? 'via proxy' : env(supplierIsTest('TRIPJACK')) },
      ai: { ok: !!ai.reachable, status: ai.status ?? null, env: 'production' },   // OpenRouter has no test host
    };
  }
  return NextResponse.json({
    ok: true,
    dbLatencyMs,
    env: process.env.VERCEL_ENV ?? 'local',
    commit: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null,
    inventory: apis.reduce<Record<string, boolean>>((acc, a) => { acc[a.key] = a.live; return acc; }, {}),
    fx: fxState(),
    suppliers,
    time,
  });
}
