// POST /api/public/razorpay-webhook — Razorpay events for wallet top-ups and customer proposal payments.
//   payment.authorized      → capture it (accounts on manual capture), so the money is not returned
//   payment.captured        → credit the top-up / customer payment whose tab closed before it reported back (once)
//   refund.processed,
//   payment.dispute.created → mark the record REFUNDED / DISPUTED and alert Global Guides. The wallet is
//                             never debited automatically: a person decides.
// Signed by Razorpay over the raw body; anything unsigned is refused.
import { NextResponse } from 'next/server';
import { creditTopup } from '@/lib/db/topup';
import { creditCustomerPayment } from '@/lib/db/customer-payments';
import { capturePayment, validWebhookSignature } from '@/lib/payments/razorpay';
import { notifyPlatform } from '@/lib/email/notify';
import { formatInr } from '@/lib/format';
import { db } from '@/lib/db/client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const raw = await req.text();
  if (!validWebhookSignature(raw, req.headers.get('x-razorpay-signature'))) return NextResponse.json({ ok: false }, { status: 401 });
  let event: any;
  try { event = JSON.parse(raw); } catch { return NextResponse.json({ ok: false }, { status: 400 }); }
  const pay = event?.payload?.payment?.entity;

  if ((event?.event === 'payment.captured' || event?.event === 'payment.authorized') && pay?.order_id && pay?.id) {
    const orderId = String(pay.order_id);
    const topup = await db.walletTopup.findUnique({ where: { orderId } });
    const cp = topup ? null : await db.customerPayment.findUnique({ where: { orderId } });
    const expected = topup?.amountPaise ?? cp?.amountPaise;
    // Not one of ours, or the amount differs: acknowledge and ignore.
    if (expected !== undefined && BigInt(pay.amount ?? 0) === expected) {
      if (event.event === 'payment.authorized') {
        // payment.captured follows and credits it. A failed capture (already captured) changes nothing.
        await capturePayment(String(pay.id), Number(expected)).catch(() => undefined);
      } else if (topup) await creditTopup(orderId, String(pay.id));
      else await creditCustomerPayment(orderId, String(pay.id));
    }
  }

  const refundOf = event?.event === 'refund.processed' ? event?.payload?.refund?.entity?.payment_id : null;
  const disputeOf = event?.event === 'payment.dispute.created' ? event?.payload?.dispute?.entity?.payment_id : null;
  const paymentId = refundOf ?? disputeOf;
  if (paymentId) {
    const status = refundOf ? 'REFUNDED' : 'DISPUTED';
    const topup = await db.walletTopup.findFirst({ where: { paymentId: String(paymentId) }, include: { agency: { select: { name: true, code: true } } } });
    const cp = topup ? null : await db.customerPayment.findUnique({ where: { paymentId: String(paymentId) }, include: { agency: { select: { name: true, code: true } }, proposal: { select: { code: true } } } });
    const row = topup ?? cp;
    if (row) {
      if (topup) await db.walletTopup.update({ where: { orderId: topup.orderId }, data: { status } });
      else await db.customerPayment.update({ where: { orderId: cp!.orderId }, data: { status } });
      const what = topup ? 'Wallet top-up' : `Customer payment for ${cp!.proposal.code}`;
      console.error(`[razorpay] ${status.toLowerCase()} for ${topup ? 'top-up' : 'customer payment'} ${row.orderId}`);
      await notifyPlatform(
        `${what} ${status === 'REFUNDED' ? 'refunded' : 'disputed'} · ${row.agency.code}`,
        [
          `${what} of ${formatInr(row.amountPaise)} by ${row.agency.name} (${row.agency.code}) was ${status === 'REFUNDED' ? 'refunded by Razorpay' : 'disputed (chargeback)'}.`,
          `Order ${row.orderId} · payment ${paymentId}${refundOf && event?.payload?.refund?.entity?.amount ? ` · refunded ${formatInr(BigInt(Math.round(Number(event.payload.refund.entity.amount) || 0)))}` : ''}.`,
          'The agency wallet was credited when the payment was captured and has not been changed. Decide whether to debit it in Admin › Agencies.',
        ].join('\n'),
      );
    }
  }
  return NextResponse.json({ ok: true });   // always 200 for a signed event, so Razorpay stops retrying
}
