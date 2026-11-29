// POST /api/search-activities — every supplier's activities for one city/date,
// priced for the party. Used by the builder's Add activity modal.
// A plain API route (not a server action): server actions invalidate the
// router cache, which re-rendered the modal's parent mid-fetch.

import { NextResponse } from 'next/server';
import { getActor } from '@/lib/auth/ctx';
import { searchAllActivities } from '@/lib/activities/search';
import { scaleActivity, upBy } from '@/lib/itinerary/sell-view';
import { counsellorSellPcts } from '@/lib/search/sell-markups';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: Request) {
  // The proxy only checks that a cookie exists; this re-checks the user (removed staff, suspended agency).
  const actor = await getActor();
  if (!actor) return NextResponse.json({ ok: false, error: 'Your session has ended. Please sign in again.' }, { status: 401 });
  const b = await req.json().catch(() => null);
  if (!b?.cityCode || !b?.fromDate) return NextResponse.json({ ok: false, error: 'Missing city or date.' }, { status: 400 });
  const res = await searchAllActivities({ cityCode: b.cityCode, fromDate: b.fromDate, toDate: b.toDate ?? b.fromDate, adults: b.paxAdults ?? 2, children: b.paxChildren ?? 0, childAges: b.childAges, includeListOnly: true });
  // Counsellors get customer-level prices only (lib/itinerary/sell-view).
  const pcts = await counsellorSellPcts(actor);
  return NextResponse.json({ ok: true, ...res, activities: pcts ? res.activities.map((a) => scaleActivity(a, upBy(pcts.ACTIVITY))) : res.activities });
}
