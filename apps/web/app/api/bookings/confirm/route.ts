// POST /api/bookings/confirm { proposalId, quoteToken?, guests?, contact?, acceptPriceChange? }
// Books every live item with its supplier (run in parallel), then finalizes the internal booking.
// See lib/bookings/confirm.ts. Owner and ops only (booking.create).

import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { routePermission } from '@/lib/auth/permissions';
import { confirmProposalBooking } from '@/lib/bookings/confirm';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// The longest single supplier chain (activity: availability, reserve, book, details) can pass 120s;
// being cut off mid-way would leave a paid booking with no supplier references. 300s is the plan ceiling.
export const maxDuration = 300;

export async function POST(req: Request) {
  const started = Date.now();
  const actor = await routePermission('booking.create');
  if (actor instanceof Response) return actor;
  const body = await req.json().catch(() => ({}));
  const res = await confirmProposalBooking({
    agencyId: actor.agencyId, userId: actor.userId,
    proposalId: String(body?.proposalId ?? ''),
    quoteToken: body?.quoteToken, guests: body?.guests, contact: body?.contact, acceptPriceChange: body?.acceptPriceChange === true,
    endUserIp: (req.headers.get('x-forwarded-for') ?? '').split(',')[0]?.trim() || undefined,
    // Stop waiting on suppliers well inside maxDuration so the result is always saved and returned.
    deadline: started + 95_000,
  });
  if (res.ok) for (const p of ['/bookings', '/proposals', '/statement', '/leads', '/dashboard']) revalidatePath(p);
  return NextResponse.json(res, { status: res.ok ? 200 : res.code === 'not_found' ? 404 : 409 });
}
