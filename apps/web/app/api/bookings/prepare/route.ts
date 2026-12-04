// POST /api/bookings/prepare { proposalId } → live price check for every hotel and Leamigo item in
// the proposal: current price, cancellation fees, rate comments. Transfers are prebooked (price
// frozen until booking). Returns a signed quote that /api/bookings/confirm will book exactly, and
// `debitPaise`: the exact amount confirm will take from the wallet (same walletDebitPaise helper).
// Owner and ops only (booking.create).

import { NextResponse } from 'next/server';
import { routePermission } from '@/lib/auth/permissions';
import { db } from '@/lib/db/client';
import { proposalToItinerary } from '@/lib/db/proposals';
import { prepareHotelBookings, signQuote, PRICE_TOLERANCE_PCT } from '@/lib/bookings/hotelbeds';
import { prepareTransfers, leamigoLegs, legLabel } from '@/lib/bookings/leamigo';
import { prepareUnifyStays } from '@/lib/bookings/unifystays';
import { prepareContractStays } from '@/lib/bookings/contract';
import { leamigoIsLive } from '@/lib/transfers/leamigo';
import { sampleItems, bookingSuppliers } from '@/lib/bookings/sample';
import { bookingMode, notChargedLines, NOTHING_TO_BOOK } from '@/lib/bookings/confirm';
import { walletDebitPaise } from '@/lib/itinerary/price';
import { TEST_BOOKING_LABEL, supplierBookingMode } from '@/lib/flags';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export async function POST(req: Request) {
  const actor = await routePermission('booking.create');
  if (actor instanceof Response) return actor;
  const body = await req.json().catch(() => ({}));
  const proposalId = String(body?.proposalId ?? '');
  const p = await db.proposal.findFirst({ where: { id: proposalId, agencyId: actor.agencyId }, include: { lead: true, agency: { select: { visaFeePaise: true, walletPaise: true, creditLimitPaise: true } } } });
  if (!p) return NextResponse.json({ ok: false, error: 'Proposal not found.' }, { status: 404 });
  const it = proposalToItinerary(p as any);
  if (!it) return NextResponse.json({ ok: false, error: 'Proposal data is unreadable.' }, { status: 422 });
  // Test-system suppliers: say so before anyone types guest details, and never price-check a refused trip.
  // (lib/flags.ts supplierBookingMode; the same check confirm makes.)
  const suppliers = bookingSuppliers(it);
  const mode = bookingMode(suppliers);
  if ('error' in mode) {
    // Name each item whose supplier is switched off, so the agent can remove it and book the rest.
    const off = new Set(suppliers.filter((s) => supplierBookingMode(s) === 'BLOCKED'));
    const reason = 'can\u2019t be booked online yet. Remove it in the builder to book the rest, or contact Global Guides.';
    const items = [
      ...it.destinations.filter((d) => (off.has('HOTELBEDS') && d.stay?.hotel.id.startsWith('HB-')) || (off.has('UNIFYSTAYS') && d.stay?.hotel.id.startsWith('US-')))
        .map((d) => ({ cityName: d.cityName, hotelName: d.stay!.hotel.name, reason })),
      ...(off.has('LEAMIGO') ? leamigoLegs(it).map((l) => ({ cityName: `Day ${l.dayNo}`, hotelName: legLabel(l), reason })) : []),
    ];
    const problems = items.length ? items : [{ cityName: 'This trip', hotelName: 'Booking', reason: mode.error }];
    return NextResponse.json({ ok: true, hotels: [], transfers: [], manual: [], problems, blocked: true, tolerancePct: PRICE_TOLERANCE_PCT, rooms: it.intake.rooms, leadName: p.lead?.customerName ?? null, leadEmail: p.lead?.customerEmail ?? null, leadPhone: p.lead?.customerPhone ?? null, notCharged: notChargedLines(it), test: null });
  }

  const [hb, us, cr, tr] = await Promise.all([
    prepareHotelBookings(it),
    prepareUnifyStays(it),
    prepareContractStays(it),
    leamigoIsLive() ? prepareTransfers(it) : Promise.resolve({ transfers: [], problems: [] }),
  ]);
  const order = it.destinations.map((d) => d.cityCode);
  const res = { ...hb, hotels: [...hb.hotels, ...us.hotels, ...cr.hotels].sort((a, b) => order.indexOf(a.cityCode) - order.indexOf(b.cityCode)), problems: [...hb.problems, ...us.problems, ...cr.problems] };
  const problems = [...sampleItems(it), ...res.problems, ...tr.problems.map((p) => ({ cityName: 'Transfers and activities', hotelName: p.label, reason: p.reason }))];
  const live = res.hotels.length + tr.transfers.length > 0;

  if (!live && !problems.length) problems.push({ cityName: 'This trip', hotelName: 'Nothing to book', reason: NOTHING_TO_BOOK });
  const isTest = mode.mode === 'TEST';

  const quotes = [...res.hotels, ...tr.transfers];
  const debitPaise = isTest ? 0 : Number(walletDebitPaise({ it, storedNetPaise: p.netCostPaise, visaFeePaise: p.agency.visaFeePaise, quotes }));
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
    leadEmail: p.lead?.customerEmail ?? null,
    leadPhone: p.lead?.customerPhone ?? null,
    debitPaise,
    balancePaise: Number(p.agency.walletPaise),
    creditLimitPaise: Number(p.agency.creditLimitPaise),
    notCharged: notChargedLines(it),
    test: isTest ? TEST_BOOKING_LABEL : null,
    // The arrival flight the agent noted in the builder, else the outbound flight's last leg.
    arrivalFlightNumber: it.days.find((d) => d.type === 'arrival')?.arrivalDetails?.flightNumber || it.flights?.segments.at(-1)?.flightNumber || null,
  });
}
