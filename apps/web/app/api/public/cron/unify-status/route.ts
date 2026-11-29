// GET /api/public/cron/unify-status — the scheduled job (vercel.json "crons") that settles pending
// Unifystays hotel bookings nobody has checked. Public path (no session), so it needs
// Authorization: Bearer <CRON_SECRET>, which Vercel sends automatically when CRON_SECRET is set.

import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { refreshPendingUnify } from '@/lib/bookings/unifystays';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

function authorised(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const a = Buffer.from(req.headers.get('authorization') ?? '');
  const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(req: Request) {
  if (!authorised(req)) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  const bookings = await refreshPendingUnify({}, 50);
  return NextResponse.json({ ok: true, bookings });
}
