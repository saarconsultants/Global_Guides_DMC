// POST /api/booking-voucher/[id]/email { message? } → emails the voucher PDF to the customer
// (the lead's email), from the agency's name with the agency as reply-to. [id] is the proposal id.
// Agency staff with access to the proposal; refused while a super admin is viewing as the agency.

import { NextResponse } from 'next/server';
import { db } from '@/lib/db/client';
import { routePermission, proposalScope } from '@/lib/auth/permissions';
import { hit } from '@/lib/rate-limit';
import { sendNotification } from '@/lib/email/notify';
import { renderVoucherPdf, PdfError } from '@/lib/pdf/documents';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const fail = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status });

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await routePermission('trip.build');
  if (actor instanceof Response) return actor;
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const message = typeof body?.message === 'string' ? body.message.trim().slice(0, 1000) : '';

  const [booking, agency] = await Promise.all([
    db.booking.findFirst({
      where: { proposalId: id, agencyId: actor.agencyId, proposal: proposalScope(actor) },
      orderBy: { bookedAt: 'desc' },
      include: { proposal: { include: { lead: true } } },
    }),
    db.agency.findUnique({ where: { id: actor.agencyId } }),
  ]);
  if (!booking || !agency) return fail('Booking not found.', 404);
  if (booking.status === 'CANCELLED') return fail('This booking was cancelled, so there is no voucher to send.', 409);
  if (booking.isTest) return fail('Test bookings can’t be emailed to customers.', 409);
  const to = booking.proposal.lead?.customerEmail?.trim();
  if (!to) return fail('Add the customer’s email to the lead first.', 400);
  if (!(await hit(`voucher-email:booking:${booking.id}`, 5, 3600)).ok) return fail('This voucher was emailed several times already. Try again in an hour.', 429);

  try {
    const file = await renderVoucherPdf(booking, agency, new URL(req.url).origin);
    const r = await sendNotification({
      template: 'voucher_to_customer',
      to,
      agency: { id: agency.id, name: agency.name, logoUrl: agency.logoUrl, primaryColor: agency.primaryColor, supportEmail: agency.supportEmail, email: agency.email, supportPhone: agency.supportPhone },
      data: { customerName: booking.proposal.lead?.customerName || 'there', agencyName: agency.name, tripName: booking.proposal.name, code: booking.proposal.code, message: message || undefined },
      attachments: [{ filename: file.filename, content: file.buffer.toString('base64') }],
    });
    if (r.status === 'SENT') return NextResponse.json({ ok: true, to });
    if (r.status === 'SKIPPED') return fail('Email is not switched on for this platform yet. Download the voucher and send it yourself.', 503);
    return fail('The email could not be sent. Try again, or download the voucher and send it yourself.', 502);
  } catch (e) {
    if (e instanceof PdfError) return fail(e.message, e.status);
    console.error('[voucher-email]', e);
    return fail('The voucher could not be emailed. Try again in a minute.', 500);
  }
}
