'use server';
import { db } from '@/lib/db/client';
import { getActor } from '@/lib/auth/ctx';
import { proposalScope } from '@/lib/auth/permissions';
import { fitsTrip, type TripChoice, type TripNeed } from '@/lib/itinerary/add-to-trip';
import type { Day } from '@/lib/itinerary/types';

/** Open trips of this user that have the searched date and the same travellers, newest first. */
export async function openTripsAction(need: TripNeed): Promise<{ ok: true; trips: TripChoice[] } | { ok: false; error: string }> {
  const actor = await getActor();
  if (!actor?.agencyId) return { ok: false, error: 'Your session has ended. Please sign in again.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(need?.date))) return { ok: false, error: 'Search with a date first.' };
  const day = new Date(`${need.date}T00:00:00Z`);
  const rows = await db.proposal.findMany({
    where: {
      agencyId: actor.agencyId, ...proposalScope(actor), status: { in: ['DRAFT', 'SENT', 'VIEWED', 'ACCEPTED'] },
      travelDate: { lte: new Date(day.getTime() + 86_400_000), gte: new Date(day.getTime() - 90 * 86_400_000) },
    },
    orderBy: { updatedAt: 'desc' }, take: 60,
    select: { id: true, code: true, name: true, status: true, days: true, travelers: true, lead: { select: { customerName: true } } },
  });
  const trips = rows.flatMap((p): TripChoice[] => {
    try {
      const days = fitsTrip({ days: JSON.parse(p.days) as Day[], rooms: JSON.parse(p.travelers).rooms }, need);
      return days.length ? [{ id: p.id, code: p.code, name: p.name, status: p.status, customer: p.lead?.customerName ?? '', days }] : [];
    } catch { return []; }
  });
  return { ok: true, trips };
}
