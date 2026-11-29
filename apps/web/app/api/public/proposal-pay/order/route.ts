// POST /api/public/proposal-pay/order { token } — the customer starts an online payment for an
// accepted proposal. Public: the share token is the authorisation. The amount is fixed here on the
// server (deposit or balance due), never taken from the browser.
import { NextResponse } from 'next/server';
import { db } from '@/lib/db/client';
import { createOrder, keyId } from '@/lib/payments/razorpay';
import { razorpayEnabled } from '@/lib/flags';
import { amountDue, OPEN_ORDER_MS, PAYABLE } from '@/lib/db/customer-payments';
import { hit, clientIp } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!razorpayEnabled()) return NextResponse.json({ ok: false, error: 'Online payment is not available. Contact your travel agent.' }, { status: 503 });
  const token = String((await req.json().catch(() => null))?.token ?? '').slice(0, 100);
  if (!token) return NextResponse.json({ ok: false, error: 'This payment link is not valid.' }, { status: 404 });
  if (!(await hit(`pay:token:${token}`, 10, 3600)).ok || !(await hit(`pay:ip:${clientIp(req)}`, 30, 3600)).ok) {
    return NextResponse.json({ ok: false, error: 'Too many tries. Wait a while and try again.' }, { status: 429 });
  }
  const p = await db.proposal.findUnique({ where: { shareToken: token }, select: { id: true, code: true, status: true, agencyId: true, pricePaise: true, paidPaise: true, depositPaise: true, agency: { select: { name: true, status: true } } } });
  if (!p || p.agency.status === 'SUSPENDED') return NextResponse.json({ ok: false, error: 'This payment link is not valid.' }, { status: 404 });
  if (!PAYABLE.includes(p.status)) return NextResponse.json({ ok: false, error: 'This proposal cannot be paid online. Contact your travel agent.' }, { status: 409 });
  const due = amountDue(p);
  if (due < 100n) return NextResponse.json({ ok: false, error: 'Nothing is due on this proposal.' }, { status: 409 });
  // A second click, tab or reload while a payment is still going through: reuse that order (Razorpay takes
  // one successful payment per order), so the same balance can't be paid twice.
  const open = await db.customerPayment.findFirst({ where: { proposalId: p.id, status: 'CREATED', createdAt: { gt: new Date(Date.now() - OPEN_ORDER_MS) } }, orderBy: { createdAt: 'desc' } });
  if (open && open.amountPaise === due) return NextResponse.json({ ok: true, orderId: open.orderId, amountPaise: Number(due), keyId: keyId(), agencyName: p.agency.name, code: p.code });
  if (open) return NextResponse.json({ ok: false, error: 'A payment is already being processed. Wait a few minutes before paying again.' }, { status: 409 });
  try {
    const order = await createOrder(Number(due), `pay-${p.code}-${Date.now().toString(36)}`, { proposalId: p.id, purpose: 'customer-payment' });
    await db.customerPayment.create({ data: { orderId: order.id, proposalId: p.id, agencyId: p.agencyId, amountPaise: due } });
    return NextResponse.json({ ok: true, orderId: order.id, amountPaise: Number(due), keyId: keyId(), agencyName: p.agency.name, code: p.code });
  } catch {
    return NextResponse.json({ ok: false, error: 'Could not start the payment. Try again in a minute.' }, { status: 502 });
  }
}
