// "Pay now" on the customer's proposal page (shown once the proposal is accepted). Server part:
// renders nothing unless online payment is switched on (razorpayEnabled), works out what is due
// (deposit or balance) and what has been paid. Amounts are in Indian rupees, as charged.
import { db } from '@/lib/db/client';
import { razorpayEnabled } from '@/lib/flags';
import { formatInr, formatDateIST } from '@/lib/format';
import { amountDue, PAYABLE } from '@/lib/db/customer-payments';
import { PayNowButton } from './pay-now-button';

export async function ProposalPayment({ token, accent }: { token: string; accent: string }) {
  if (!razorpayEnabled()) return null;
  const p = await db.proposal.findUnique({
    where: { shareToken: token },
    select: { status: true, pricePaise: true, paidPaise: true, depositPaise: true, currency: true, agency: { select: { name: true, status: true } }, customerPayments: { where: { status: 'PAID' }, orderBy: { paidAt: 'desc' }, take: 1, select: { paidAt: true } } },
  });
  if (!p || p.agency.status === 'SUSPENDED' || !PAYABLE.includes(p.status)) return null;
  const due = amountDue(p);
  const isDeposit = p.depositPaise != null && p.depositPaise > 0n && p.paidPaise < p.depositPaise && p.depositPaise < p.pricePaise;
  const lastPaid = p.customerPayments[0]?.paidAt;

  return (
    <div className="mt-4 rounded-md bg-white/10 border border-white/25 px-4 py-3 text-sm space-y-2">
      {p.paidPaise > 0n && (
        <p>{due === 0n ? 'Paid in full' : 'Paid so far'}: <span className="money font-bold">{formatInr(p.paidPaise)}</span>{lastPaid ? ` (last payment ${formatDateIST(lastPaid)})` : ''}. Thank you.</p>
      )}
      {due >= 100n && (
        <>
          <p>{isDeposit ? 'Advance to confirm your trip' : p.paidPaise > 0n ? 'Balance to pay' : 'Amount to pay'}: <span className="money font-bold">{formatInr(due)}</span>{p.currency !== 'INR' ? ' (charged in Indian rupees)' : ''}</p>
          <PayNowButton token={token} amountLabel={formatInr(due)} accent={accent} />
          <p className="text-xs text-white/70">Pay securely by UPI, card or net banking. {p.agency.name} is told as soon as the payment goes through.</p>
        </>
      )}
    </div>
  );
}
