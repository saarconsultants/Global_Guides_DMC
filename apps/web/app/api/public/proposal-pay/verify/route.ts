// POST /api/public/proposal-pay/verify { token, orderId, paymentId, signature } — the checkout reporting
// back. Credits only a payment the gateway has captured, for this order, this amount and this
// proposal. The webhook credits it too if this call never arrives (exactly once either way).
import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { db } from '@/lib/db/client';
import { capturedPayment, validPaymentSignature } from '@/lib/payments/razorpay';
import { creditCustomerPayment } from '@/lib/db/customer-payments';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const b = await req.json().catch(() => null);
  const token = String(b?.token ?? ''), orderId = String(b?.orderId ?? ''), paymentId = String(b?.paymentId ?? '');
  const cp = await db.customerPayment.findUnique({ where: { orderId }, include: { proposal: { select: { shareToken: true } } } });
  if (!cp || !token || cp.proposal.shareToken !== token) return NextResponse.json({ ok: false, error: 'Payment not found.' }, { status: 404 });
  if (!validPaymentSignature(orderId, paymentId, b?.signature)) return NextResponse.json({ ok: false, error: 'The payment could not be verified. If money left your account, contact your travel agent with the payment reference.' }, { status: 400 });
  try {
    const pay = await capturedPayment(paymentId, cp.amountPaise);
    if (pay.order_id !== orderId || BigInt(pay.amount) !== cp.amountPaise) return NextResponse.json({ ok: false, error: 'The payment does not match this proposal.' }, { status: 400 });
    if (pay.status !== 'captured') return NextResponse.json({ ok: true, pending: true, message: 'Payment received and being processed. It is confirmed as soon as the bank confirms it, usually within minutes.' });
    await creditCustomerPayment(orderId, paymentId);
    revalidatePath(`/p/${token}`);
    return NextResponse.json({ ok: true, paid: true });
  } catch {
    return NextResponse.json({ ok: true, pending: true, message: 'Payment received. We could not confirm it with the bank just now; it is confirmed automatically shortly.' });
  }
}
