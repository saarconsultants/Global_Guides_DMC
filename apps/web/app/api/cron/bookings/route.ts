// GET /api/cron/bookings — daily job (vercel.json "crons"): checks every Unifystays hotel still
// waiting for the supplier and records the answer (refunding stays that ended unconfirmed).
// Needs `Authorization: Bearer <CRON_SECRET>` (Vercel sends it for cron jobs); refused when unset.
// Hotelbeds and Leamigo rows that never got an answer are settled by staff in Admin › Bookings.

import { NextResponse } from 'next/server';
import { cronAuthorised } from '@/lib/cron';
import { refreshPendingUnify } from '@/lib/bookings/status-check';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export async function GET(req: Request) {
  if (!cronAuthorised(req)) return NextResponse.json({ ok: false }, { status: 401 });
  // Stop well inside the time limit; the rest wait for tomorrow.
  const r = await refreshPendingUnify({}, 100, Date.now() + 90_000);
  return NextResponse.json({ ok: true, ...r });
}
