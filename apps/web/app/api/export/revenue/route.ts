import { NextResponse } from 'next/server';
import { requireSuperAdmin } from '@/lib/auth/ctx';
import { listAllCommissions } from '@/lib/db/commissions';
import { csvFromRows } from '@/lib/csv';
import { revenueFilter } from '@/lib/admin/commission-math';
import { productLabel } from '@/components/admin/commission-labels';
import { statusLabel } from '@/lib/labels';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// "2026-09-05 15:07:00" in India time: sorts correctly in a spreadsheet.
const IST = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata', dateStyle: 'short', timeStyle: 'medium' });
// shortcut: one query capped at 100,000 rows (years of entries at today's volume); page with a cursor if it ever gets near that.
const MAX_ROWS = 100_000;

export async function GET(req: Request) {
  await requireSuperAdmin();
  const url = new URL(req.url);
  // Same filters as the Estimated commission page; unknown values fall back to safe defaults.
  const f = revenueFilter({ days: url.searchParams.get('days'), agency: url.searchParams.get('agency'), product: url.searchParams.get('product') });
  const rows = await listAllCommissions({ where: f.where, take: MAX_ROWS });

  const headers = ['Date (India time)', 'Agency code', 'Agency name', 'Proposal', 'Proposal stage', 'Product', 'Basis (INR)', 'Estimated commission (INR)', 'Note'];
  const tableRows = rows.map((r) => [
    IST.format(r.createdAt),
    r.agency.code,
    r.agency.name,
    r.proposal.code,
    statusLabel(r.proposal.status),
    productLabel(r.productType),
    Number(r.basisPaise) / 100,
    Number(r.amountPaise) / 100,
    r.note ?? '',
  ]);
  const csv = csvFromRows(headers, tableRows);

  return new NextResponse(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="estimated-commission-${f.days}-${new Date().toISOString().slice(0, 10)}.csv"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
