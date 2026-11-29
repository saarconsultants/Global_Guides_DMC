// GET /api/invoice/[proposalId] → the proposal's GST tax invoice PDF.
// The first request issues it (next number from the agency's invoice prefix and sequence); every
// later request returns the same invoice, printed from its stored snapshot. Only for agencies with
// a GSTIN and a GST rate, and only once the trip is booked (a live booking that is not a TEST one).
// Signed-in agency staff with access to the proposal (counsellors: their own).

import { db } from '@/lib/db/client';
import { requireAgency } from '@/lib/auth/ctx';
import { getOrIssueInvoice, renderInvoicePdf, pdfResponse, pdfErrorResponse } from '@/lib/pdf/documents';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function GET(req: Request, { params }: { params: Promise<{ proposalId: string }> }) {
  const actor = await requireAgency();
  const { proposalId } = await params;
  try {
    const inv = await getOrIssueInvoice(actor, proposalId);
    const agency = await db.agency.findUniqueOrThrow({ where: { id: actor.agencyId } });
    return pdfResponse(await renderInvoicePdf(inv, agency, new URL(req.url).origin));
  } catch (e) {
    return pdfErrorResponse(e);
  }
}
