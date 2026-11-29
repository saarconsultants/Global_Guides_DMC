'use client';
// Customer "Pay now": creates the order on the server (the amount is fixed there), opens Razorpay's
// checkout under the agency's name, then reports back so the payment is confirmed straight away.
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { loadCheckout } from '@/components/wallet/online-topup';

type Status = { tone: 'ok' | 'info' | 'error'; text: string } | null;

export function PayNowButton({ token, amountLabel, accent }: { token: string; amountLabel: string; accent: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);

  async function pay() {
    setBusy(true); setStatus(null);
    try {
      const order = await fetch('/api/public/proposal-pay/order', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token }) }).then((r) => r.json());
      if (!order.ok) { setStatus({ tone: 'error', text: order.error ?? 'Could not start the payment.' }); return; }
      if (!(await loadCheckout())) { setStatus({ tone: 'error', text: 'The payment window could not load. Check your connection or ad blocker and try again.' }); return; }
      await new Promise<void>((done) => {
        new (window as any).Razorpay({
          key: order.keyId, order_id: order.orderId, amount: order.amountPaise, currency: 'INR',
          name: order.agencyName, description: `Payment for ${order.code}`,
          handler: async (res: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => {
            const v = await fetch('/api/public/proposal-pay/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token, orderId: res.razorpay_order_id, paymentId: res.razorpay_payment_id, signature: res.razorpay_signature }) }).then((r) => r.json()).catch(() => null);
            if (v?.paid) setStatus({ tone: 'ok', text: 'Payment received. Thank you!' });
            else if (v?.pending) setStatus({ tone: 'info', text: v.message });
            // The money may have moved even if our check failed: say so, with the reference.
            else setStatus({ tone: 'error', text: `${v?.error ?? 'We could not confirm the payment yet.'} Payment reference: ${res.razorpay_payment_id}` });
            router.refresh(); done();
          },
          modal: { ondismiss: () => done() },
        }).open();
      });
    } catch {
      setStatus({ tone: 'error', text: 'Network error. Nothing was charged. Try again.' });
    } finally { setBusy(false); }
  }

  return (
    <div className="space-y-2">
      <button type="button" onClick={pay} disabled={busy} className="inline-flex items-center justify-center min-h-11 px-5 rounded-md font-bold text-ink disabled:opacity-60" style={{ background: accent }}>
        {busy ? 'Opening payment…' : `Pay ${amountLabel} now`}
      </button>
      {status && <p role={status.tone === 'error' ? 'alert' : 'status'} className={`text-sm ${status.tone === 'error' ? 'text-red-200' : 'text-white'}`}>{status.text}</p>}
    </div>
  );
}
