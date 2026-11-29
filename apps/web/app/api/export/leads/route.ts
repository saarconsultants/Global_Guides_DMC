import { NextResponse } from 'next/server';
import { routePermission } from '@/lib/auth/permissions';
import { listLeads } from '@/lib/db/proposals';
import { leadFilter } from '@/lib/leads/filter';
import { leadSourceLabel, statusLabel } from '@/lib/labels';
import { formatDateIST, formatTripDate, todayIST } from '@/lib/format';
import { csvFromRows } from '@/lib/csv';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The leads list as CSV, with the same filters (and the same counsellor scope) as /leads. */
export async function GET(req: Request) {
  const actor = await routePermission('lead.manage');
  if (actor instanceof Response) return actor;
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const { rows } = await listLeads({ ...leadFilter(sp, actor.userId), take: 5000 });

  const csv = csvFromRows(
    ['Created', 'Customer', 'Phone', 'Email', 'Destinations', 'Leaving from', 'Travel date', 'Nights', 'Adults', 'Children', 'Budget (INR)', 'Stage', 'Follow up', 'Looked after by', 'Source', 'Quotes', 'Latest quote', 'Latest quote (INR)'],
    rows.map((l) => {
      const latest = l.proposals.find((p) => p.status !== 'SUPERSEDED') ?? l.proposals[0];
      return [
        formatDateIST(l.createdAt), l.customerName, l.customerPhone ?? '', l.customerEmail ?? '', l.destinations, l.originCity ?? '',
        l.travelDate ? formatTripDate(l.travelDate) : '', l.nights ?? '', l.adults ?? '', l.children ?? '',
        l.budgetPaise != null ? Number(l.budgetPaise) / 100 : '', statusLabel(l.status),
        l.followUpAt ? formatTripDate(l.followUpAt) : '', l.assignee ? (l.assignee.name ?? l.assignee.email) : '',
        leadSourceLabel(l.source) ?? '', l.proposals.length, latest?.code ?? '', latest ? Number(latest.pricePaise) / 100 : '',
      ];
    }),
  );
  return new NextResponse(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="leads-${actor.agency?.code ?? 'agency'}-${todayIST()}.csv"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
