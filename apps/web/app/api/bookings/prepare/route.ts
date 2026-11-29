// POST /api/bookings/prepare { proposalId } → live Hotelbeds price check for
// every hotel and Leamigo transfer in the proposal: current price, cancellation
// fees, rate comments. Transfers are prebooked (price frozen until booking).
// Returns a signed quote that /api/bookings/confirm will book exactly.

import { NextResponse } from 'next/server';
import { requireAgency } from '@/lib/auth/ctx';
import { db } from '@/lib/db/client';
import { proposalToItinerary } from '@/lib/db/proposals';
import { prepareHotelBookings, signQuote, PRICE_TOLERANCE_PCT } from '@/lib/bookings/hotelbeds';
import { prepareTransfers } from '@/lib/bookings/leamigo';
import { prepareUnifyStays } from '@/lib/bookings/unifystays';
import { leamigoIsLive } from '@/lib/transfers/leamigo';
import { sampleItems, bookingMode } from '@/lib/bookings/sample';
import { TEST_BOOKING_LABEL } from '@/lib/flags';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export async function POST(req: Request) {
  const actor = await requireAgency();
  const body = await req.json().catch(() => ({}));
  const proposalId = String(body?.proposalId ?? '');
  const p = await db.proposal.findFirst({ where: { id: proposalId, agencyId: actor.agencyId }, include: { lead: true } });
  if (!p) return NextResponse.json({ ok: false, error: 'Proposal not found.' }, { status: 404 });
  const it = proposalToItinerary(p as any);
  if (!it) return NextResponse.json({ ok: false, error: 'Proposal data is unreadable.' }, { status: 422 });
  // Test-system suppliers: say so before anyone types guest details, and never price-check a refused trip.
  const bm = bookingMode(it);
  if (bm.mode === 'BLOCKED') {
    return NextResponse.json({ ok: true, hotels: [], transfers: [], manual: [], problems: [{ cityName: 'Booking', hotelName: 'Online booking', reason: bm.reason }], tolerancePct: PRICE_TOLERANCE_PCT, rooms: it.intake.rooms, leadName: p.lead?.customerName ?? null });
  }

  const [hb, us, tr] = await Promise.all([
    prepareHotelBookings(it),
    prepareUnifyStays(it),
    leamigoIsLive() ? prepareTransfers(it) : Promise.resolve({ transfers: [], problems: [] }),
  ]);
  const order = it.destinations.map((d) => d.cityCode);
  const res = { ...hb, hotels: [...hb.hotels, ...us.hotels].sort((a, b) => order.indexOf(a.cityCode) - order.indexOf(b.cityCode)), problems: [...hb.problems, ...us.problems] };
  const problems = [...sampleItems(it), ...res.problems, ...tr.problems.map((p) => ({ cityName: 'Leamigo', hotelName: p.label, reason: p.reason }))];
  const live = res.hotels.length + tr.transfers.length > 0;
  const signed = live && problems.length === 0 ? signQuote(proposalId, res.hotels, tr.transfers) : undefined;
  return NextResponse.json({
    ok: true,
    ...res,
    problems,
    transfers: tr.transfers,
    token: signed?.token,
    expiresAt: signed?.expiresAt,
    tolerancePct: PRICE_TOLERANCE_PCT,
    rooms: it.intake.rooms,
    leadName: p.lead?.customerName ?? null,
    testBooking: bm.mode === 'TEST' ? TEST_BOOKING_LABEL : undefined,
    flightsToTicket: !!it.flights,
  });
}
