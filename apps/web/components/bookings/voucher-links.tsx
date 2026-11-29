'use client';
// Document actions on a booking row: open the voucher, email it to the customer, open the tax
// invoice. The voucher is hidden for cancelled bookings; email needs the customer's email; the
// invoice shows only when the agency issues GST invoices (GSTIN and a GST rate in Settings).

import { useState } from 'react';
import { FileCheck, Mail, Receipt, AlertTriangle } from 'lucide-react';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toast';

const LINK = 'inline-flex items-center gap-1 min-h-6 hit-area text-xs font-semibold text-crimson-700 hover:underline';

export function VoucherLinks({ proposalId, code, status, isTest, customerEmail, invoiceOn }: {
  proposalId: string; code: string; status: string; isTest?: boolean; customerEmail?: string | null; invoiceOn?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (status === 'CANCELLED') return null;

  async function send() {
    setSending(true); setError(null);
    try {
      const res = await fetch(`/api/booking-voucher/${proposalId}/email`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j.ok) { setError(j.error ?? 'The voucher could not be emailed. Try again.'); return; }
      toast.success('Voucher emailed', `Sent to ${j.to}.`);
      setOpen(false); setMessage('');
    } catch {
      setError('No connection. Check your internet and try again.');
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <a href={`/api/booking-voucher/${proposalId}`} target="_blank" rel="noreferrer" className={LINK} aria-label={`Open voucher PDF for ${code} (opens in a new tab)`}>
        <FileCheck className="w-3.5 h-3.5" aria-hidden />Voucher
      </a>
      {customerEmail && !isTest && (
        <button type="button" onClick={() => { setError(null); setOpen(true); }} className={LINK} aria-label={`Email voucher for ${code} to the customer`}>
          <Mail className="w-3.5 h-3.5" aria-hidden />Email voucher
        </button>
      )}
      {invoiceOn && !isTest && (status === 'CONFIRMED' || status === 'PENDING') && (
        <a href={`/api/invoice/${proposalId}`} target="_blank" rel="noreferrer" className={LINK} aria-label={`Open tax invoice for ${code} (opens in a new tab)`}>
          <Receipt className="w-3.5 h-3.5" aria-hidden />Tax invoice
        </a>
      )}

      <Dialog open={open} onClose={() => setOpen(false)} title={`Email voucher · ${code}`} size="sm">
        <div className="space-y-4 text-left whitespace-normal">
          <p className="text-sm text-[rgb(var(--text-secondary))]">The voucher PDF goes to <span className="font-semibold text-ink break-all">{customerEmail}</span>. Replies come to your agency email.</p>
          {status !== 'CONFIRMED' && <p className="text-xs text-warning-500">Some services on this booking are not confirmed yet. The voucher says so.</p>}
          <div>
            <label htmlFor={`vmsg-${proposalId}`} className="label block mb-1.5">Message (optional)</label>
            <textarea id={`vmsg-${proposalId}`} value={message} onChange={(e) => setMessage(e.target.value)} maxLength={1000} rows={3}
              className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-crimson-500" />
          </div>
          {error && <p role="alert" className="rounded-md border border-danger-500/30 bg-danger-100 text-danger-500 px-3 py-2 text-xs inline-flex items-start gap-2 w-full"><AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" aria-hidden />{error}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={sending}>Cancel</Button>
            <Button onClick={send} disabled={sending}>{sending ? 'Sending…' : 'Send voucher'}</Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
