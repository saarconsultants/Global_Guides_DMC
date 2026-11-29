// GET /api/proposal-pdf/[id] → branded itinerary PDF for a saved proposal.
// Signed-in agency staff only; counsellors see only their own proposals (proposalScope).

import { db } from '@/lib/db/client';
import { requireAgency } from '@/lib/auth/ctx';
import { findProposalFor, renderProposalPdf, pdfResponse, pdfErrorResponse, PdfError } from '@/lib/pdf/documents';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await requireAgency();
  const { id } = await params;
  try {
    const [p, agency] = await Promise.all([findProposalFor(actor, id), db.agency.findUnique({ where: { id: actor.agencyId } })]);
    if (!p || !agency) throw new PdfError('Proposal not found.', 404);
    return pdfResponse(await renderProposalPdf(p, agency, new URL(req.url).origin));
  } catch (e) {
    return pdfErrorResponse(e);
  }
}
