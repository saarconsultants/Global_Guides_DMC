'use client';
// Admin › Contracts › one contract: status buttons and the price tester.
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { toast } from '@/components/ui/toast';
import { deleteContractAction, setContractStatusAction, testContractPriceAction, type StayOption } from '@/app/actions/contracts';

export function ContractActions({ id, status, flags }: { id: string; status: string; flags: number }) {
  const [busy, start] = useTransition();
  const [ask, setAsk] = useState<null | 'live' | 'delete'>(null);
  const router = useRouter();
  const run = (fn: () => Promise<{ ok: true; message: string } | { ok: false; error: string }>, after?: () => void) => start(async () => {
    const r = await fn().catch(() => ({ ok: false as const, error: 'Could not save. Try again.' }));
    if (r.ok) { toast.success('Saved', r.message); after ? after() : router.refresh(); } else toast.error('Not saved', r.error);
  });
  return (
    <div className="flex flex-wrap gap-2">
      {status !== 'LIVE' && <Button size="sm" disabled={busy} onClick={() => setAsk('live')}>Mark checked &amp; make live</Button>}
      {status === 'LIVE' && <Button size="sm" variant="secondary" disabled={busy} onClick={() => run(() => setContractStatusAction(id, 'OFF'))}>Take offline</Button>}
      <Button size="sm" variant="secondary" disabled={busy} onClick={() => setAsk('delete')}>Delete</Button>
      <ConfirmDialog
        open={ask === 'live'}
        message={`Make this contract live? Agents will see these prices in Maldives hotel search and can book them.${flags ? ` It still has ${flags} review flag${flags > 1 ? 's' : ''}: make sure each is checked against the PDF.` : ''}`}
        confirmLabel="Make live" onConfirm={() => { setAsk(null); run(() => setContractStatusAction(id, 'LIVE')); }} onCancel={() => setAsk(null)}
      />
      <ConfirmDialog
        open={ask === 'delete'} message="Delete this contract? It can be imported again from its file."
        confirmLabel="Delete" onConfirm={() => { setAsk(null); run(() => deleteContractAction(id), () => router.push('/admin/contracts' as any)); }} onCancel={() => setAsk(null)}
      />
    </div>
  );
}

export function ContractPriceTester({ id, from }: { id: string; from: string }) {
  const [busy, start] = useTransition();
  const [res, setRes] = useState<{ options: StayOption[] } | { error: string } | null>(null);
  const [open, setOpen] = useState<number | null>(0);
  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const childAges = String(f.get('childAges') ?? '').split(/[\s,]+/).filter(Boolean).map(Number).filter((n) => Number.isFinite(n));
    start(async () => {
      const r = await testContractPriceAction(id, { checkIn: String(f.get('checkIn')), checkOut: String(f.get('checkOut')), adults: Number(f.get('adults')), childAges, rooms: Number(f.get('rooms')), today: String(f.get('today') || '') || undefined })
        .catch(() => ({ ok: false as const, error: 'Could not price. Try again.' }));
      setRes(r.ok ? { options: r.options } : { error: r.error }); setOpen(0);
    });
  }
  return (
    <section className="rounded-lg border border-border-subtle bg-surface p-4 space-y-3">
      <h2 className="font-bold text-ink">Price tester</h2>
      <p className="text-xs text-[rgb(var(--text-secondary))]">Work out a stay as the platform will price it (net USD, before your markup). Compare it with a hand calculation from the PDF.</p>
      <form onSubmit={submit} className="flex flex-wrap items-end gap-3 text-sm">
        <label className="grid gap-1">Check-in<input name="checkIn" type="date" required defaultValue={from} className="control h-9" /></label>
        <label className="grid gap-1">Check-out<input name="checkOut" type="date" required className="control h-9" /></label>
        <label className="grid gap-1">Rooms<input name="rooms" type="number" min={1} max={4} defaultValue={1} className="control h-9 w-20" /></label>
        <label className="grid gap-1">Adults per room<input name="adults" type="number" min={1} max={9} defaultValue={2} className="control h-9 w-24" /></label>
        <label className="grid gap-1">Child ages per room<input name="childAges" placeholder="e.g. 8, 4" className="control h-9 w-32" /></label>
        <label className="grid gap-1">Booking date<input name="today" type="date" className="control h-9" aria-describedby="today-hint" /></label>
        <Button type="submit" size="sm" disabled={busy}>{busy ? 'Pricing…' : 'Price it'}</Button>
      </form>
      <p id="today-hint" className="text-xs text-[rgb(var(--text-secondary))]">Booking date is optional (default today): set it to test early-booking offers and booking windows.</p>
      {res && 'error' in res && <p role="alert" className="text-sm text-danger-500">{res.error}</p>}
      {res && 'options' in res && (
        <ul className="divide-y divide-border-subtle text-sm">
          {res.options.map((o, i) => (
            <li key={i} className="py-2">
              <button type="button" onClick={() => setOpen(open === i ? null : i)} aria-expanded={open === i} className="flex w-full justify-between gap-3 text-left">
                <span><b>{o.roomName}</b> · {o.mealLabel}{o.transfer ? ` · ${o.transfer}` : ''}{o.offer ? ` · ${o.offer}` : ''}</span>
                <span className="tnum font-bold">${o.totalUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })}</span>
              </button>
              {open === i && (
                <table className="mt-1 w-full text-xs tnum"><tbody>
                  {o.lines.map((l, j) => <tr key={j}><td className="py-0.5 pr-3">{l.label}</td><td className="py-0.5 text-right">${l.usd.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td></tr>)}
                </tbody></table>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
