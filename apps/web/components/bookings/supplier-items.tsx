'use client';
// Per-booking supplier list: every hotel, transfer and activity with its reference and status,
// a two-step cancel (fee preview → confirm), and for transfers and activities the live status,
// driver, contacts, voucher and changes. Cancel, Check status and changes show only for roles
// that may book (canManage); the server enforces the same rule. `inline` renders the list on a page
// (booking detail) instead of behind the Manage button.

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toast';
import { formatINR } from '@/lib/utils';
import { statusLabel } from '@/lib/labels';
import { formatTripDate } from '@/lib/format';
import { supplierDateTime } from '@/lib/bookings/dates';
import { Settings2, Loader2 } from 'lucide-react';

export interface SupplierRow {
  supplier: 'HOTELBEDS' | 'UNIFYSTAYS' | 'LEAMIGO' | 'CONTRACT';
  status: 'CONFIRMED' | 'PENDING' | 'FAILED' | 'CANCELLED';
  reference?: string;
  title: string;
  detail: string;
  netPaise: number;
  error?: string;
  /** Unifystays rows: lets Check status find a booking whose reference never arrived. */
  idempotencyKey?: string;
  /** Set once cancelled or refunded. */
  cancellation?: { at?: string; feePaise: number; refundPaise: number };
  /** What the wallet was charged for this item (detail page). */
  chargedPaise?: number;
  /** Cancellation terms in words, as agreed at booking (detail page). */
  terms?: string[];
  /** Guest names on this item (detail page). */
  guests?: string;
}

export function SupplierItems({ bookingId, code, items, canManage = true, isTest = false, testLabel, inline = false, showMoney = false }: { bookingId: string; code: string; items: SupplierRow[]; canManage?: boolean; isTest?: boolean; testLabel?: string; inline?: boolean; showMoney?: boolean }) {
  const money = formatINR;   // wallet amounts are rupees, whatever the selling currency
  const router = useRouter();
  const [dialogOpen, setOpen] = useState(false);
  const open = inline || dialogOpen;
  const [busy, setBusy] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ ref: string; feePaise: number; refundPaise: number; estimate?: boolean } | null>(null);

  const route = (s: SupplierRow['supplier']) => (s === 'LEAMIGO' ? '/api/bookings/cancel-transfer' : '/api/bookings/cancel-hotel');

  async function refresh(item: SupplierRow) {
    setBusy(item.reference ?? item.idempotencyKey!);
    try {
      const j = await fetch('/api/bookings/hotel-status', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(item.reference ? { bookingId, reference: item.reference } : { bookingId, key: item.idempotencyKey }) }).then((r) => r.json());
      if (!j.ok) { toast.error('Could not check', j.error ?? 'Try again.'); return; }
      toast.success('Status checked', j.message);
      router.refresh();
    } catch { toast.error('Network error', 'Try again in a minute.'); }
    finally { setBusy(null); }
  }

  async function call(item: SupplierRow, confirm: boolean) {
    setBusy(item.reference!);
    try {
      const r = await fetch(route(item.supplier), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ bookingId, reference: item.reference, confirm, ...(confirm && preview ? { expectedFeePaise: preview.feePaise } : {}) }) });
      const j = await r.json();
      // The fee went up since the preview (a deadline passed): show the new figure, cancel nothing.
      if (j.feeChanged) { setPreview({ ref: item.reference!, feePaise: j.feePaise, refundPaise: j.refundPaise, estimate: preview?.estimate }); toast.info('Cancellation fee changed', 'Check the new fee and confirm again.'); return; }
      if (!j.ok) { toast.error('Could not cancel', j.error ?? 'Try again.'); return; }
      // A cancellation the supplier finished since the last try comes back done, even from a preview.
      if (!confirm && !j.cancelled) { setPreview({ ref: item.reference!, feePaise: j.feePaise, refundPaise: j.refundPaise, estimate: j.estimate }); return; }
      toast.success('Cancelled', `${item.title} cancelled. ${j.test ? 'Test booking: nothing was charged.' : j.refundPaise > 0 ? `${money(j.refundPaise)} refunded to your wallet.` : 'No refund is due under the cancellation terms.'}${j.released ? ' The proposal is back to Accepted.' : ''}`);
      setPreview(null);
      router.refresh();
    } catch { toast.error('Network error', 'Check the booking status before retrying.'); }
    finally { setBusy(null); }
  }

  const body = (
        <div className="space-y-3">
          {isTest && testLabel && <p role="note" className="rounded-md border-2 border-dashed border-warning-500 bg-amber-50 px-3 py-2 text-sm font-bold text-amber-900 text-center">{testLabel}</p>}
          {items.map((it, i) => (
            <div key={i} className="rounded-md border border-border-subtle p-3 text-sm space-y-1">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-semibold text-ink">{it.title}</p>
                  <p className="text-xs text-[rgb(var(--text-secondary))]">{it.detail}</p>
                  {it.guests && <p className="text-xs text-[rgb(var(--text-secondary))]">Guests: <span className="text-ink">{it.guests}</span></p>}
                </div>
                <div className="text-right shrink-0">
                  <p className="font-mono text-xs">{it.reference ?? '—'}</p>
                  <p className={`text-xs font-semibold ${it.status === 'CONFIRMED' ? 'text-success-600' : it.status === 'CANCELLED' ? 'text-[rgb(var(--text-tertiary))]' : it.status === 'PENDING' ? 'text-amber-900' : 'text-danger-500'}`}>{it.status === 'PENDING' ? 'Waiting for supplier' : statusLabel(it.status)}</p>
                  {showMoney && !isTest && it.chargedPaise !== undefined && <p className="money text-xs text-[rgb(var(--text-secondary))]">Charged {money(it.chargedPaise)}</p>}
                </div>
              </div>
              {it.terms && (
                <div className="text-xs text-[rgb(var(--text-secondary))]">
                  <p className="font-semibold text-ink">Cancellation terms</p>
                  {it.terms.length ? it.terms.map((t, k) => <p key={k}>{t}</p>) : <p>Non-refundable: no refund if cancelled.</p>}
                </div>
              )}
              {it.error && <p className={`text-xs ${it.status === 'PENDING' ? 'text-amber-900' : 'text-danger-500'}`}>{it.error}</p>}
              {it.cancellation && (it.status === 'CANCELLED' || it.status === 'FAILED') && (isTest || showMoney || (it.status === 'CANCELLED' && it.cancellation.at)) && (
                <p className="text-xs text-[rgb(var(--text-secondary))]">
                  {it.status === 'CANCELLED' && it.cancellation.at ? `Cancelled ${formatTripDate(it.cancellation.at.slice(0, 10))}${isTest || showMoney ? ' · ' : '.'}` : ''}
                  {isTest ? 'Test booking: nothing was charged.' : showMoney && <>{it.cancellation.refundPaise > 0 ? `${money(it.cancellation.refundPaise)} returned to your wallet` : 'No refund'}{it.cancellation.feePaise > 0 ? ` · supplier fee ${money(it.cancellation.feePaise)}` : ''}.</>}
                </p>
              )}
              {canManage && it.supplier === 'UNIFYSTAYS' && it.status === 'PENDING' && (it.reference || it.idempotencyKey) && (
                <div className="flex justify-end">
                  <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => refresh(it)}>{busy && busy === (it.reference ?? it.idempotencyKey) ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Check status'}</Button>
                </div>
              )}
              {it.supplier === 'LEAMIGO' && it.reference && it.status !== 'PENDING' && <LeamigoLivePanel bookingId={bookingId} reference={it.reference} ourStatus={it.status} open={open} canManage={canManage} />}
              {canManage && it.status === 'CONFIRMED' && it.reference && (
                preview?.ref === it.reference ? (
                  <div role="status" className="rounded bg-amber-50 text-amber-900 px-3 py-2 text-xs flex items-center justify-between gap-3">
                    <span>{preview.estimate ? 'Estimated cancellation fee' : 'Cancellation fee'} {money(preview.feePaise)} · {isTest ? 'test booking, nothing to refund' : preview.refundPaise > 0 ? `refund ${money(preview.refundPaise)} to wallet` : 'no refund is due'}.{preview.estimate ? ' The supplier confirms the final amount.' : ''}</span>
                    <span className="flex gap-2 shrink-0">
                      <Button size="sm" variant="ghost" onClick={() => setPreview(null)}>Keep</Button>
                      <Button size="sm" disabled={!!busy} onClick={() => call(it, true)}>{busy === it.reference ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Confirm cancel'}</Button>
                    </span>
                  </div>
                ) : (
                  <div className="flex justify-end">
                    <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => call(it, false)}>
                      {busy === it.reference ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Cancel…'}
                    </Button>
                  </div>
                )
              )}
            </div>
          ))}
        </div>
  );
  if (inline) return body;

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-1 min-h-6 hit-area text-xs font-semibold text-crimson-700 hover:underline" title="Hotels, transfers and activities in this booking">
        <Settings2 className="w-3.5 h-3.5" />Manage
      </button>
      <Dialog open={dialogOpen} onClose={() => { setOpen(false); setPreview(null); }} title={`Booking items · ${code}`} size="md">
        {body}
      </Dialog>
    </>
  );
}

interface Live {
  status: string; serviceStatus?: string; supplierReference?: string; confirmationDeadline?: string;
  driver?: { name?: string; phone?: string; vehicle?: string; color?: string; plate?: string };
  supplier?: { name?: string; phone?: string; email?: string; emergency?: string; contact247?: string; reservations?: string };
  meetingPoints: string[]; voucherUrl?: string; voucherCodes: string[]; flightNumber?: string; addons: string[];
  from?: string; to?: string; travelDate?: string; travelTime?: string; passengers?: number; vehicle?: string; hours?: number; kmsIncluded?: number;
  tickets: Array<{ name: string; quantity: number }>; policies: string[];
}

const nice = (s?: string) => (s ? s.replace(/_/g, ' ') : '');
const inputCls = 'control h-10 w-full text-sm';

/** What Leamigo says right now about one item, and the changes it allows. */
function LeamigoLivePanel({ bookingId, reference, ourStatus, open, canManage }: { bookingId: string; reference: string; ourStatus: SupplierRow['status']; open: boolean; canManage: boolean }) {
  const [live, setLive] = useState<Live | null>(null);
  const [product, setProduct] = useState<'transfer' | 'rental' | 'activity' | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [mode, setMode] = useState<'amend' | 'reschedule' | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const post = (payload: object) => fetch('/api/bookings/supplier-manage', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ bookingId, reference, ...payload }) }).then((r) => r.json());
  const load = () => {
    setState('loading');
    post({ action: 'details' }).then((j) => { if (j.ok) { setLive(j.live); setProduct(j.product); setState('ready'); } else setState('error'); }).catch(() => setState('error'));
  };
  useEffect(() => { if (open) load(); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  async function save() {
    setSaving(true);
    try {
      if (mode === 'reschedule' && (!form.start || !form.end || form.end <= form.start)) { toast.error('Check the times', 'The new end must be after the new start.'); return; }
      const j = await post(mode === 'amend' ? { action: 'amend', amend: form } : { action: 'reschedule', startDateTime: form.start, endDateTime: form.end });
      if (!j.ok) { toast.error('Could not send the change', j.error ?? 'Try again.'); return; }
      toast.success('Sent to the supplier', mode === 'amend' ? 'The booking was updated.' : 'The supplier will confirm the new time.');
      setMode(null); setForm({}); load();
    } catch { toast.error('Network error', 'Check the booking before retrying.'); }
    finally { setSaving(false); }
  }

  if (state === 'loading') return <p className="text-xs text-[rgb(var(--text-secondary))] pt-1"><Loader2 className="inline w-3 h-3 animate-spin mr-1" />Checking with the supplier…</p>;
  if (state === 'error' || !live) return <p role="status" className="text-xs text-[rgb(var(--text-secondary))] pt-1">Live details couldn&apos;t load. Reopen to try again.</p>;

  const cancelledThere = /cancel/i.test(`${live.status} ${live.serviceStatus ?? ''}`);
  const contact = live.supplier;
  const field = (k: string, label: string, type = 'text', placeholder?: string) => (
    <label className="block text-xs"><span className="label block mb-1">{label}</span>
      <input type={type} className={inputCls} placeholder={placeholder} value={form[k] ?? ''} onChange={(e) => setForm({ ...form, [k]: e.target.value })} /></label>
  );

  return (
    <div className="pt-2 mt-1 border-t border-border-subtle space-y-1 text-xs text-[rgb(var(--text-secondary))]">
      <p>Supplier status: <span className="font-semibold text-ink capitalize">{nice(live.status)}{live.serviceStatus ? ` · ${nice(live.serviceStatus)}` : ''}</span></p>
      {ourStatus === 'CONFIRMED' && cancelledThere && <p role="alert" className="rounded bg-amber-50 text-amber-900 px-2 py-1">The supplier shows this as cancelled.{canManage ? ' Press Cancel to record it and receive the refund.' : ' Ask your agency owner or ops to record it.'}</p>}
      {(live.from || live.to) && <p>Route: <span className="text-ink">{[live.from, live.to].filter(Boolean).join(' → ')}</span></p>}
      {live.travelDate && <p>When: <span className="text-ink tnum">{[formatTripDate(live.travelDate), live.travelTime].filter(Boolean).join(' at ')}</span></p>}
      {(live.passengers || live.vehicle || live.hours) && <p>Booked: <span className="text-ink">{[live.passengers ? `${live.passengers} guest${live.passengers !== 1 ? 's' : ''}` : null, live.vehicle, live.hours ? `${live.hours} hours` : null, live.kmsIncluded ? `${live.kmsIncluded} km included` : null].filter(Boolean).join(' · ')}</span></p>}
      {live.tickets.length > 0 && <p>Tickets: <span className="text-ink">{live.tickets.map((t) => `${t.quantity} × ${t.name}`).join(', ')}</span></p>}
      {live.supplierReference && <p>Supplier reference: <span className="font-mono text-ink">{live.supplierReference}</span></p>}
      {live.confirmationDeadline && <p>Confirm by: <span className="text-ink tnum">{supplierDateTime(live.confirmationDeadline)}</span> (local time)</p>}
      {live.driver && <p>Driver: <span className="text-ink">{[live.driver.name, live.driver.phone, live.driver.vehicle, live.driver.color, live.driver.plate].filter(Boolean).join(' · ')}</span></p>}
      {contact && <p>Supplier: <span className="text-ink">{[contact.name, contact.phone, contact.email].filter(Boolean).join(' · ')}</span></p>}
      {(contact?.emergency || contact?.contact247) && <p>Emergency: <span className="text-ink">{[contact.emergency, contact.contact247].filter(Boolean).join(' · ')}</span></p>}
      {live.flightNumber && <p>Flight: <span className="font-mono text-ink">{live.flightNumber}</span></p>}
      {live.meetingPoints.length > 0 && <p>Meeting point: <span className="text-ink">{live.meetingPoints.join(' · ')}</span></p>}
      {live.addons.length > 0 && <p>Add-ons: <span className="text-ink">{live.addons.join(', ')}</span></p>}
      {live.policies.length > 0 && <p>Policies: <span className="text-ink">{live.policies.join(' · ')}</span></p>}
      {live.voucherCodes.length > 0 && <p>Voucher codes: <span className="font-mono text-ink">{live.voucherCodes.join(', ')}</span></p>}
      {live.voucherUrl && (live.voucherUrl.startsWith('data:image/')
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={live.voucherUrl} alt="Supplier voucher code" className="w-32 h-32 rounded border border-border-subtle bg-white" />
        : live.voucherUrl.startsWith('https://') ? <p><a href={live.voucherUrl} target="_blank" rel="noreferrer" className="font-semibold text-crimson-700 hover:underline">Open supplier voucher</a></p> : null)}

      {canManage && ourStatus === 'CONFIRMED' && !cancelledThere && !mode && (
        <div className="flex justify-end gap-2 pt-1">
          {product !== 'activity' && <Button size="sm" variant="secondary" onClick={() => setMode('amend')}>Change details</Button>}
          {product === 'activity' && /headout/i.test(contact?.name ?? '') && <Button size="sm" variant="secondary" onClick={() => setMode('reschedule')}>Reschedule</Button>}
        </div>
      )}
      {mode === 'amend' && (
        <>
          <p className="pt-1">Fill in only what needs to change. Anything left blank stays as it is.</p>
          <div className="grid sm:grid-cols-2 gap-2">
            {field('firstName', 'First name')}{field('lastName', 'Last name')}{field('email', 'Email', 'email')}{field('phone', 'Mobile with country code', 'tel', '+919876543210')}
            {product === 'transfer' && field('flightNumber', 'Flight number', 'text', live.flightNumber)}{field('specialRequirements', 'Notes for the driver')}
          </div>
        </>
      )}
      {mode === 'reschedule' && (
        <div className="grid sm:grid-cols-2 gap-2 pt-1">
          {field('start', 'New start', 'datetime-local')}{field('end', 'New end', 'datetime-local')}
        </div>
      )}
      {mode && (
        <div className="flex justify-end gap-2 pt-1">
          <Button size="sm" variant="ghost" onClick={() => { setMode(null); setForm({}); }}>Back</Button>
          <Button size="sm" disabled={saving} onClick={save}>{saving ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Send to the supplier'}</Button>
        </div>
      )}
    </div>
  );
}
