'use client';
// Settle one booking item (Admin › Bookings): mark it booked with the supplier reference, or not
// booked (refund). A short note is required; it goes to the admin audit log.
import { useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { toast } from '@/components/ui/toast';
import type { SettleOutcome, SettleResult } from '@/app/actions/admin-bookings';

export function SettleItemForm({ action, pending }: { action: (fd: FormData) => Promise<SettleResult>; pending: boolean }) {
  const [busy, start] = useTransition();
  const [ask, setAsk] = useState<{ fd: FormData; form: HTMLFormElement } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = (outcome: SettleOutcome) => (e: React.MouseEvent<HTMLButtonElement>) => {
    const form = e.currentTarget.form!;
    const fd = new FormData(form);
    fd.set('outcome', outcome);
    if (outcome === 'BOOKED') send(fd, form); else setAsk({ fd, form });
  };
  function send(fd: FormData, form: HTMLFormElement) {
    start(async () => {
      const r = await action(fd).catch(() => ({ ok: false as const, error: 'Could not save. Try again.' }));
      if (r.ok) { setError(null); form.reset(); toast.success('Saved', r.message); } else setError(r.error);
    });
  }
  return (
    <form className="mt-2 grid gap-2 sm:grid-cols-[1fr_1.4fr_auto] items-start" onSubmit={(e) => e.preventDefault()}>
      <fieldset disabled={busy} className="contents">
        {pending
          ? <input name="reference" className="control h-9 text-sm" aria-label="Supplier booking reference" placeholder="Supplier reference (if booked)" autoComplete="off" />
          : <span className="text-xs text-[rgb(var(--text-secondary))] self-center">Never refunded</span>}
        <input name="reason" required className="control h-9 text-sm" aria-label="Note for the audit log" placeholder="Note: who you checked with, what they said" autoComplete="off" />
        <div className="flex gap-2">
          {pending && <Button size="sm" type="button" onClick={run('BOOKED')}>Mark booked</Button>}
          <Button size="sm" type="button" variant="secondary" onClick={run(pending ? 'NOT_BOOKED' : 'REFUND_FAILED')}>{pending ? 'Not booked: refund' : 'Refund'}</Button>
        </div>
      </fieldset>
      <ConfirmDialog open={!!ask} message="Refund this item to the agency wallet? This cannot be undone." confirmLabel="Refund" onConfirm={() => { const a = ask!; setAsk(null); send(a.fd, a.form); }} onCancel={() => setAsk(null)} />
      {error && <p role="alert" className="sm:col-span-3 text-xs text-danger-500">{error}</p>}
    </form>
  );
}
