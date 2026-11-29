// POST /api/bookings/supplier-manage { bookingId, reference, action, ... }
// Any Leamigo item on this agency's booking:
//   action='details'    → live status, driver, supplier contacts, meeting points, voucher
//   action='amend'      → guest details, flight number, notes (transfers and rentals)
//   action='reschedule' → new start and end (Headout activities)
// Changes are for owner and ops only (booking.create); details are readable by any staff.

import { errSummary } from '@/lib/observability';
import { NextResponse } from 'next/server';
import { requireAgency } from '@/lib/auth/ctx';
import { routePermission } from '@/lib/auth/permissions';
import { db } from '@/lib/db/client';
import { leamigoBookingLive, amendTransferBooking, amendRentalBooking, rescheduleActivityBooking } from '@gg/leamigo';
import { productOf } from '@/lib/bookings/leamigo';
import { changeSupplierItems } from '@/lib/bookings/settle';
import type { SupplierItem } from '@/lib/bookings/confirm';
import { hideSupplierNames } from '@/lib/labels';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const actor = body?.action === 'details' ? await requireAgency() : await routePermission('booking.create');
  if (actor instanceof Response) return actor;
  const booking = await db.booking.findFirst({ where: { id: String(body?.bookingId ?? ''), agencyId: actor.agencyId } });
  if (!booking?.supplierJson) return NextResponse.json({ ok: false, error: 'Booking not found.' }, { status: 404 });
  const items = JSON.parse(booking.supplierJson) as SupplierItem[];
  const entry = items.find((h) => h.supplier === 'LEAMIGO' && h.reference === body?.reference);
  if (!entry || entry.supplier !== 'LEAMIGO' || !entry.reference) return NextResponse.json({ ok: false, error: 'No transfer or activity booking with that reference.' }, { status: 404 });
  const product = productOf(entry);
  if (body?.action !== 'details' && entry.status !== 'CONFIRMED') return NextResponse.json({ ok: false, error: 'Only confirmed items can be changed.' }, { status: 409 });

  try {
    if (body?.action === 'details') {
      return NextResponse.json({ ok: true, product, live: await leamigoBookingLive(product, entry.reference) });
    }
    if (body?.action === 'amend') {
      if (product === 'activity') return NextResponse.json({ ok: false, error: 'Activities can be rescheduled, not amended.' }, { status: 400 });
      const a = body.amend ?? {};
      const clean = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
      const change = {
        firstName: clean(a.firstName, 60), lastName: clean(a.lastName, 60), email: clean(a.email, 120), phone: clean(a.phone, 20),
        specialRequirements: clean(a.specialRequirements, 500), flightNumber: product === 'transfer' ? clean(a.flightNumber, 12) : undefined,
      };
      if (!Object.values(change).some(Boolean)) return NextResponse.json({ ok: false, error: 'Enter at least one change.' }, { status: 400 });
      // Same rules as at booking, for the fields being changed.
      if (change.email && !/^\S+@\S+\.\S+$/.test(change.email)) return NextResponse.json({ ok: false, error: 'Enter a valid email.' }, { status: 400 });
      if (change.phone) {
        change.phone = change.phone.replace(/[\s-]/g, '');
        if (!/^\+\d{8,15}$/.test(change.phone)) return NextResponse.json({ ok: false, error: 'Enter the mobile number with country code, e.g. +919876543210.' }, { status: 400 });
      }
      if (product === 'transfer') await amendTransferBooking(entry.reference, change);
      else await amendRentalBooking(entry.reference, change);
      await syncFromSupplier(booking.id, actor.agencyId, product, entry.reference);
      return NextResponse.json({ ok: true });
    }
    if (body?.action === 'reschedule') {
      if (product !== 'activity') return NextResponse.json({ ok: false, error: 'Only activities can be rescheduled here.' }, { status: 400 });
      const start = String(body.startDateTime ?? ''), end = String(body.endDateTime ?? '');
      if (!start || !end) return NextResponse.json({ ok: false, error: 'Enter the new start and end.' }, { status: 400 });
      if (Number.isNaN(Date.parse(start)) || !(Date.parse(end) > Date.parse(start))) return NextResponse.json({ ok: false, error: 'The new end must be after the new start.' }, { status: 400 });
      await rescheduleActivityBooking(entry.reference, { startDateTime: start, endDateTime: end, comment: typeof body.comment === 'string' ? body.comment.slice(0, 300) : undefined });
      await syncFromSupplier(booking.id, actor.agencyId, product, entry.reference);
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ ok: false, error: 'Unknown action.' }, { status: 400 });
  } catch (e: any) {
    console.error('[supplier-manage]', errSummary(e));
    // Adapter errors are already plain sentences; anything else gets a fixed one.
    return NextResponse.json({ ok: false, error: e?.name === 'LeamigoError' ? hideSupplierNames(e.message) : 'The supplier could not make that change. Try again, or contact support.' }, { status: 502 });
  }
}

/** After a change, copy the supplier's date and time back onto the booking so the voucher and list match. Best effort. */
async function syncFromSupplier(bookingId: string, agencyId: string, product: ReturnType<typeof productOf>, reference: string) {
  try {
    const live = await leamigoBookingLive(product, reference);
    if (!live.travelDate && !live.travelTime) return;
    // Through the one booking-item writer (compare-and-swap), so a cancel landing meanwhile is never overwritten.
    await changeSupplierItems(bookingId, agencyId, (items) => {
      const x = items.find((h) => h.supplier === 'LEAMIGO' && h.reference === reference);
      if (!x || x.supplier !== 'LEAMIGO') return null;
      Object.assign(x, { pickupDate: live.travelDate?.slice(0, 10) || x.pickupDate, pickupTime: live.travelTime || x.pickupTime });
      return {};
    });
  } catch { /* the change itself succeeded; the voucher also reads live details */ }
}
