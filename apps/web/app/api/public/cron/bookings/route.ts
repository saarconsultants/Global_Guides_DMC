// GET /api/public/cron/bookings — daily job (vercel.json "crons"): checks every Unifystays hotel still
// waiting for the supplier and records the answer (refunding stays that ended unconfirmed).
// Needs `Authorization: Bearer <CRON_SECRET>` (Vercel sends it for cron jobs); refused when unset.
// Hotelbeds and Leamigo rows that never got an answer are settled by staff in Admin › Bookings.

import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { db } from '@/lib/db/client';
import { checkUnifyItem } from '@/lib/bookings/status-check';
import type { SupplierItem } from '@/lib/bookings/confirm';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

function authorised(req: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const got = Buffer.from(req.headers.get('authorization') ?? ''), want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

export async function GET(req: Request) {
  if (!authorised(req)) return NextResponse.json({ ok: false }, { status: 401 });
  const started = Date.now();
  const rows = await db.booking.findMany({ where: { status: 'PENDING' }, select: { id: true, agencyId: true, supplierJson: true }, orderBy: { bookedAt: 'asc' }, take: 100 });
  let checked = 0, failed = 0;
  for (const b of rows) {
    let items: SupplierItem[];
    try { items = JSON.parse(b.supplierJson ?? '[]'); } catch { continue; }
    for (const h of items) {
      if (Date.now() - started > 90_000) break;   // stay inside the time limit; the rest wait for tomorrow
      if (h.supplier !== 'UNIFYSTAYS' || h.status !== 'PENDING') continue;
      try {
        await checkUnifyItem(b.id, b.agencyId, h.reference ? { reference: h.reference } : { key: h.idempotencyKey }, null, items);
        checked++;
      } catch (e) {
        failed++;
        console.error('[cron/bookings]', b.id, (e as Error)?.message);
      }
    }
  }
  return NextResponse.json({ ok: true, checked, failed });
}
