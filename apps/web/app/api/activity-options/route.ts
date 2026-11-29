// POST /api/activity-options — one Leamigo activity's options for a party, asked for
// when an agent opens a listing that search didn't get to check.

import { NextResponse } from 'next/server';
import { leamigoActivityOptions } from '@gg/leamigo';
import { getActor } from '@/lib/auth/ctx';
import { cleanAges } from '@/lib/activities/search';
import { scaleActivityOption, upBy } from '@/lib/itinerary/sell-view';
import { counsellorSellPcts } from '@/lib/search/sell-markups';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ ok: false, error: 'Please sign in.' }, { status: 401 });
  const b = await req.json().catch(() => null);
  const id = Number(b?.activityId);
  if (!id) return NextResponse.json({ ok: false, error: 'Missing activity.' }, { status: 400 });
  try {
    const children = Number(b.children) || 0;
    const options = await leamigoActivityOptions(id, Number(b.adults) || 1, children, cleanAges(b.childAges, children));
    // Counsellors get customer-level prices only (lib/itinerary/sell-view).
    const pcts = await counsellorSellPcts(actor);
    return NextResponse.json({ ok: true, options: pcts ? options.map((o) => scaleActivityOption(o, upBy(pcts.ACTIVITY))) : options });
  } catch {
    return NextResponse.json({ ok: false, error: 'The supplier did not answer.' }, { status: 502 });
  }
}
