import { NextResponse } from 'next/server';
import { z } from 'zod';
import { recordProposalAcceptance, recordProposalChangeRequest, recordProposalDecline, type ResponseRefusal } from '@/lib/db/share';
import { hit, clientIp } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// ACCEPT marks the proposal accepted, DECLINE declines it (optional reason), REQUEST_CHANGES passes
// the customer's message to the agency (status unchanged). `company` is a honeypot: people never see it.
const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('ACCEPT'), company: z.string().optional() }),
  z.object({ action: z.literal('REQUEST_CHANGES'), message: z.string().trim().min(1).max(2000), company: z.string().optional() }),
  z.object({ action: z.literal('DECLINE'), reason: z.string().trim().max(1000).optional(), company: z.string().optional() }),
]);

const REFUSED: Record<ResponseRefusal, { status: number; error: string }> = {
  not_found: { status: 404, error: 'This proposal link is no longer valid.' },
  closed: { status: 409, error: 'This proposal can no longer be changed. Please contact your travel agent.' },
  expired: { status: 409, error: 'This quote has expired. Please ask your travel agent for a fresh quote.' },
  unavailable: { status: 404, error: 'This page is not available.' },
};

export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const body = await req.json().catch(() => ({}));
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: 'Please check your message and try again.' }, { status: 400 });
  }
  if (parsed.data.company) return NextResponse.json({ ok: true });   // a robot filled the hidden field
  const [byToken, byIp] = await Promise.all([hit(`respond:token:${token}`, 10, 3600), hit(`respond:ip:${clientIp(req)}`, 30, 3600)]);
  if (!byToken.ok || !byIp.ok) {
    return NextResponse.json({ ok: false, error: 'Too many messages in a short time. Please wait a while and try again, or contact your travel agent directly.' }, { status: 429 });
  }
  try {
    const d = parsed.data;
    const r = d.action === 'ACCEPT' ? await recordProposalAcceptance(token)
      : d.action === 'DECLINE' ? await recordProposalDecline(token, d.reason)
      : await recordProposalChangeRequest(token, d.message);
    if (r !== true) return NextResponse.json({ ok: false, error: REFUSED[r].error }, { status: REFUSED[r].status });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error('[proposal respond]', e);
    return NextResponse.json({ ok: false, error: "We couldn't send that just now. Please try again." }, { status: 500 });
  }
}
