import { NextResponse } from 'next/server';
import { getActor } from '@/lib/auth/ctx';
import { can } from '@/lib/auth/permissions';
import { loadAgencyReport, reportMonths } from '@/lib/reports/agency';
import { csvFromRows } from '@/lib/csv';
import { formatTripDate, todayIST } from '@/lib/format';
import { statusLabel } from '@/lib/labels';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const inr = (p: bigint) => Number(p) / 100;

/** One table of /reports as CSV: ?table=month|destination|staff|funnel|outstanding&months=3|6|12 */
export async function GET(req: Request) {
  const actor = await getActor();
  if (!actor?.agencyId) return NextResponse.json({ ok: false, error: 'Sign in again.' }, { status: 401 });
  const url = new URL(req.url);
  const months = reportMonths(url.searchParams.get('months') ?? undefined);
  const table = url.searchParams.get('table') ?? 'month';
  const r = await loadAgencyReport(actor as typeof actor & { agencyId: string }, months);
  const cost = can(actor.role, 'cost.view');

  let headers: string[]; let rows: unknown[][];
  switch (table) {
    case 'destination':
      headers = ['Destination', 'Bookings', 'Sales (INR)'];
      rows = r.byDestination.map((d) => [d.label, d.bookings, inr(d.salesPaise)]);
      break;
    case 'staff':
      headers = ['Name', 'Quotes created', 'Sent', 'Won', 'Win rate %', 'Bookings', 'Sales (INR)', ...(cost ? ['Margin (INR)'] : [])];
      rows = r.byStaff.map((s) => [s.name, s.quotes, s.sent, s.won, s.winPct, s.bookings, inr(s.salesPaise), ...(cost ? [inr(s.marginPaise)] : [])]);
      break;
    case 'funnel':
      headers = ['Step', 'Quotes', '% of created'];
      rows = r.funnel.map((f) => [f.label, f.count, f.pctOfCreated]);
      break;
    case 'outstanding':
      headers = ['Quote', 'Customer', 'Travel date', 'Stage', 'Total (INR)', 'Paid online (INR)', 'Balance (INR)'];
      rows = r.outstanding.map((p) => [p.code, p.lead?.customerName ?? p.name, formatTripDate(p.travelDate), statusLabel(p.status), inr(p.pricePaise), inr(p.paidPaise), inr(p.duePaise)]);
      break;
    default:
      headers = ['Month', 'Bookings', 'Sales (INR)', ...(cost ? ['Net cost (INR)', 'Margin (INR)'] : [])];
      rows = [...r.byMonth, r.total].map((m) => [m.label, m.bookings, inr(m.salesPaise), ...(cost ? [inr(m.netPaise), inr(m.marginPaise)] : [])]);
  }
  return new NextResponse(csvFromRows(headers, rows), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="report-${table}-${months}m-${actor.agency?.code ?? 'agency'}-${todayIST()}.csv"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
