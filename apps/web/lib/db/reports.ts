import { db } from './client';
import { bucketByMonth, reportStart, type MonthRow } from '@/lib/reports';

/** Last 12 India-time months of quotes for one agency, newest first. Bounded to that window. */
export async function salesByMonth(agencyId: string, now = new Date()): Promise<MonthRow[]> {
  const rows = await db.proposal.findMany({
    where: { agencyId, createdAt: { gte: reportStart(now) }, status: { not: 'SUPERSEDED' } },
    select: { createdAt: true, status: true, pricePaise: true },
  });
  return bucketByMonth(rows, now);
}
