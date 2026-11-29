'use client';
// Proposals list: what the customer has paid online ("Paid ₹X"), and, while online payment is on,
// a Deposit control that sets how much the customer pays first (blank = the full price).
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Pill } from '@/components/ui/pill';
import { toast } from '@/components/ui/toast';
import { formatInr } from '@/lib/format';
import { setProposalDepositAction } from '@/app/actions/proposal-payment';

export function PaymentStatus({ proposalId, status, pricePaise, paidPaise, depositPaise, online }: {
  proposalId: string; status: string; pricePaise: number; paidPaise: number; depositPaise: number | null; online: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(depositPaise ? String(depositPaise / 100) : '');
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const canSet = online && paidPaise < pricePaise && status !== 'DECLINED' && status !== 'SUPERSEDED';
  if (paidPaise <= 0 && !canSet) return null;

  const save = () => start(async () => {
    const r = await setProposalDepositAction(proposalId, text);
    if (!r.ok) { setError(r.error); return; }
    setOpen(false); setError(null);
    toast.success('Saved', r.depositPaise ? `The customer pays ${formatInr(r.depositPaise)} first, then the balance.` : 'The customer pays the full price online.');
    router.refresh();
  });

  return (
    <>
      {paidPaise > 0 && <Pill variant="success">{paidPaise >= pricePaise ? 'Paid' : 'Part paid'} {formatInr(paidPaise)}</Pill>}
      {paidPaise > pricePaise && status !== 'SUPERSEDED' && <Pill variant="warning">Refund due to customer {formatInr(paidPaise - pricePaise)}</Pill>}
      {canSet && (
        <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center min-h-6 hit-area text-xs font-semibold text-crimson-700 hover:underline" title="How much the customer pays online first">
          {depositPaise ? `Deposit ${formatInr(depositPaise)}` : 'Set deposit'}
        </button>
      )}
      <Dialog open={open} onClose={() => setOpen(false)} title="Online payment deposit" size="sm">
        <div className="space-y-3 text-sm">
          <p className="text-[rgb(var(--text-secondary))]">Once the customer accepts, their proposal page shows Pay now. Enter a deposit to collect first, or leave it blank to collect the full price of {formatInr(pricePaise)}.</p>
          <label className="block"><span className="label block mb-1">Deposit (₹)</span>
            <input className="control w-full" inputMode="decimal" placeholder="Full price" value={text} onChange={(e) => setText(e.target.value)} aria-invalid={!!error} aria-describedby={error ? 'deposit-error' : undefined} />
          </label>
          {error && <p id="deposit-error" role="alert" className="text-xs text-danger-500">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button disabled={pending} onClick={save}>{pending ? 'Saving…' : 'Save'}</Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
