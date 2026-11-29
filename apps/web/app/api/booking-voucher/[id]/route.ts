// GET /api/booking-voucher/[id] → branded booking voucher PDF.
// [id] is the PROPOSAL id (one live booking per proposal; the newest one is used).
// Signed-in agency staff only (customers get the voucher from their agent); counsellors only for
// their own proposals.

import { db } from '@/lib/db/client';
import { requireAgency } from '@/lib/auth/ctx';
import { proposalScope } from '@/lib/auth/permissions';
import { renderVoucherPdf, pdfResponse, pdfErrorResponse, PdfError } from '@/lib/pdf/documents';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await requireAgency();
  const { id } = await params;
  try {
    const [booking, agency] = await Promise.all([
      db.booking.findFirst({
        where: { proposalId: id, agencyId: actor.agencyId, proposal: proposalScope(actor) },
        orderBy: { bookedAt: 'desc' },
        include: { proposal: { include: { lead: true } } },
      }),
      db.agency.findUnique({ where: { id: actor.agencyId } }),
    ]);
    if (!booking || !agency) throw new PdfError('Booking not found.', 404);
    return pdfResponse(await renderVoucherPdf(booking, agency, new URL(req.url).origin));
  } catch (e) {
    return pdfErrorResponse(e);
  }
}
