// GET /p/[token]/pdf → the customer's own copy of the proposal PDF (public: the share token is the
// key, like the proposal page). A replaced version follows the chain to the latest one; a suspended
// agency's links show nothing. Rate-limited per link and per IP because rendering costs a few seconds.

import { headers } from 'next/headers';
import { NextResponse } from 'next/server';
import { db } from '@/lib/db/client';
import { hit, clientIp } from '@/lib/rate-limit';
import { latestVersionToken } from '@/lib/db/share';
import { renderProposalPdf, pdfResponse, pdfErrorResponse, PdfError } from '@/lib/pdf/documents';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  try {
    const ip = clientIp(await headers());
    if (!(await hit(`pdf:token:${token}`, 20, 3600)).ok || !(await hit(`pdf:ip:${ip}`, 60, 3600)).ok) {
      throw new PdfError('Too many downloads. Try again in an hour.', 429);
    }
    const p = await db.proposal.findUnique({ where: { shareToken: token }, include: { lead: true, agency: true } });
    if (!p || p.agency.status === 'SUSPENDED') throw new PdfError('This page is not available.', 404);
    if (p.status === 'SUPERSEDED' && p.supersededById) {
      // Follow the revision chain to the newest version (same helper as the share page).
      const next = await latestVersionToken(p);
      if (next) return NextResponse.redirect(new URL(`/p/${next}/pdf`, req.url));
    }
    return pdfResponse(await renderProposalPdf(p, p.agency, new URL(req.url).origin));
  } catch (e) {
    return pdfErrorResponse(e);
  }
}
