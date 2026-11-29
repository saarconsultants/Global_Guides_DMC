import { NextResponse } from 'next/server';
import { requireSuperAdmin } from '@/lib/auth/ctx';
import { listAllCommissions } from '@/lib/db/commissions';
import { csvFromRows } from '@/lib/csv';
import { productLabel } from '@/components/admin/commission-labels';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const RANGES = ['7', '30', '90', '365', 'all'];
// "2026-09-05 15:07:00" in India time: sorts correctly in a spreadsheet.
const IST = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata', dateStyle: 'short', timeStyle: 'medium' });

export async function GET(req: Request) {
  await requireSuperAdmin();
  const raw = new URL(req.url).searchParams.get('days') ?? '30';
  const days = RANGES.includes(raw) ? raw : '30';
  let since: Date | undefined;
  if (days !== 'all') { since = new Date(); since.setDate(since.getDate() - parseInt(days, 10)); }

  const rows = await listAllCommissions({ take: 5000 });
  const filtered = rows.filter((r) => (!since || r.createdAt >= since));

  const headers = ['Date (IST)', 'Agency code', 'Agency name', 'Proposal', 'Product', 'Basis (INR)', 'Amount (INR)', 'Note'];
  const tableRows = filtered.map((r) => [
    IST.format(r.createdAt),
    r.agency?.code ?? '',
    r.agency?.name ?? '',
    r.proposal?.code ?? '',
    productLabel(r.productType),
    Number(r.basisPaise) / 100,
    Number(r.amountPaise) / 100,
    r.note ?? '',
  ]);
  const csv = csvFromRows(headers, tableRows);

  return new NextResponse(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="revenue-${days}-${new Date().toISOString().slice(0,10)}.csv"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
