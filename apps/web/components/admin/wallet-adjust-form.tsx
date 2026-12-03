'use client';
// Admin wallet credit / refund / debit. Confirms with the exact amount and agency name, and asks a
// second time above Rs 5,00,000. The server action re-checks everything (lib/admin/wallet-adjust.ts).
import { useRef, useState, useTransition } from 'react';
import { toast } from '@/components/ui/toast';
import { Input, Label, FormField } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { WALLET_ADJUST_TYPES, checkWalletAdjust, parseRupeesToPaise, formatRupeesExact, LARGE_ADJUST_PAISE } from '@/lib/admin/wallet-adjust';

type Result = { ok: true } | { ok: false; error: string };

export function WalletAdjustForm({ action, agencyName }: { action: (fd: FormData) => Promise<Result>; agencyName: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  // One question, then a second one above the large-amount line.
  const [ask, setAsk] = useState<{ fd: FormData; question: string; money: string; debit: boolean; large: boolean; second: boolean } | null>(null);
  const ref = useRef<HTMLFormElement>(null);
  const paise = parseRupeesToPaise(amount);

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const type = String(fd.get('type'));
    const check = checkWalletAdjust({ type, amount: String(fd.get('amount')), note: String(fd.get('note')), confirmLarge: true });
    if (!check.ok) { setError(check.error); return; }
    setError(null);
    const money = formatRupeesExact(check.paise);
    const question = type === 'DEBIT' ? `Take ${money} out of ${agencyName}'s wallet?` : `Add ${money} to ${agencyName}'s wallet${type === 'REFUND' ? ' as a refund' : ''}?`;
    setAsk({ fd, question, money, debit: type === 'DEBIT', large: check.large, second: false });
  }

  function confirmed() {
    if (!ask) return;
    const { fd, money, debit } = ask;
    if (ask.large && !ask.second) {
      setAsk({ ...ask, second: true, question: `Second check: ${money} is above ${formatRupeesExact(LARGE_ADJUST_PAISE)}. Is the amount exactly right?` });
      return;
    }
    if (ask.large) fd.set('confirmLarge', 'yes');
    setAsk(null);
    start(async () => {
      try {
        const res = await action(fd);
        if (!res.ok) { setError(res.error); return; }
        toast.success('Wallet updated', `${money} ${debit ? 'taken from' : 'added to'} ${agencyName}'s wallet.`);
        ref.current?.reset();
        setAmount('');
      } catch {
        setError('Something went wrong. Check the wallet history before trying again.');
      }
    });
  }

  return (
    <>
    <ConfirmDialog open={!!ask} message={ask?.question} confirmLabel={ask?.debit ? 'Take money out' : 'Add money'} destructive={!!ask?.debit} onConfirm={confirmed} onCancel={() => setAsk(null)} />
    <form ref={ref} onSubmit={submit} noValidate className="space-y-2" aria-describedby={error ? 'wallet-adjust-error' : undefined}>
      <fieldset disabled={pending} className="contents">
        <div>
          <Label>Entry type</Label>
          <select name="type" defaultValue="CREDIT" className="control">
            {WALLET_ADJUST_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </div>
        <FormField>
          <Label required>Amount (₹)</Label>
          <Input name="amount" inputMode="decimal" autoComplete="off" required placeholder="e.g. 25,000" className="money" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </FormField>
        {paise != null && <p className="text-xs text-[rgb(var(--text-secondary))]" aria-live="polite">{formatRupeesExact(paise)}</p>}
        <FormField>
          <Label required>Reason or bank reference</Label>
          <Input name="note" required maxLength={500} placeholder="e.g. NEFT UTR 4521…" />
        </FormField>
        {error && <p id="wallet-adjust-error" role="alert" className="rounded-md bg-danger-100 text-danger-500 px-3 py-2 text-sm">{error}</p>}
        <Button size="sm" className="w-full" disabled={pending}>{pending ? 'Saving…' : 'Post wallet entry'}</Button>
      </fieldset>
    </form>
    </>
  );
}
