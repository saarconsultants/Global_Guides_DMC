// GET /api/flyer/[templateId] → one-page flyer for a published template in the signed-in agency's
// brand, with the agency's markup and display currency. Downloads as a file.

import { db } from '@/lib/db/client';
import { requireAgency } from '@/lib/auth/ctx';
import { renderFlyerPdf, pdfResponse, pdfErrorResponse, PdfError } from '@/lib/pdf/documents';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function GET(req: Request, { params }: { params: Promise<{ templateId: string }> }) {
  const actor = await requireAgency();
  const { templateId } = await params;
  try {
    const [t, agency] = await Promise.all([
      db.itineraryTemplate.findFirst({ where: { id: templateId, published: true } }),
      db.agency.findUnique({ where: { id: actor.agencyId } }),
    ]);
    if (!t || !agency) throw new PdfError('This flyer is no longer available.', 404);
    return pdfResponse(await renderFlyerPdf(t, agency, new URL(req.url).origin), true);
  } catch (e) {
    return pdfErrorResponse(e);
  }
}
