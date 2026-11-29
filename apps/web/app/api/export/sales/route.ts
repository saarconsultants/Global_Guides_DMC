import { NextResponse } from 'next/server';
import { routePermission } from '@/lib/auth/permissions';
import { salesByMonth } from '@/lib/db/reports';
import { csvFromRows } from '@/lib/csv';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const actor = await routePermission('performance.viewAll');
  if (actor instanceof Response) return actor;
  const months = await salesByMonth(actor.agencyId);
  const csv = csvFromRows(
    ['Month', 'Quotes', 'Sent', 'Won', 'Booked', 'Sales value of won quotes (INR)'],
    months.map((m) => [m.month, m.quotes, m.sent, m.won, m.booked, Number(m.salesPaise) / 100]),
  );
  return new NextResponse(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="monthly-sales-${new Date().toISOString().slice(0, 10)}.csv"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
