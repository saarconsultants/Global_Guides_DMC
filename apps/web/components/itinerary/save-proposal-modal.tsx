'use client';
import { useEffect, useState } from 'react';
import { Dialog } from '@/components/ui/dialog';
import { Input, Label } from '@/components/ui/input';
import { Button, ButtonLink } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { toast } from '@/components/ui/toast';
import { useMoney } from '@/components/providers/currency-provider';
import { Check, Copy, ExternalLink, MessageCircle, Mail, Percent } from 'lucide-react';
import { waNumber } from '@/lib/utils';
import { emailProposalToCustomerAction, markProposalSentAction } from '@/app/actions/save-proposal';

interface Props {
  open: boolean;
  onClose: () => void;
  /** The effective markup % for this trip (agency rules, or this proposal's own %). */
  defaultMarkupPct: number;
  netPaise: number;
  /** The markup in paise those rules give, so the untouched preview matches the saved price exactly. */
  defaultMarkupPaise: number;
  /** Owner/ops see net cost, margin and can change the markup; counsellors see the customer price only. */
  canViewCost: boolean;
  /** Lines with sample (made-up) prices. */
  sampleCount?: number;
  /** The saved proposal being edited: its customer details are prefilled and saving updates it. */
  editing?: { code: string; status: string; customerName?: string; customerEmail?: string; customerPhone?: string };
  /** A new trip started from a lead: its contact details fill the empty fields. */
  prefill?: { name: string; email: string; phone: string } | null;
  /** markupPct is set only when the agent typed their own %; otherwise the agency's rules apply. */
  onSave: (args: { customer: { name: string; email?: string; phone?: string }; markupPct?: number }) => Promise<{ ok: true; id: string; code: string; shareToken: string } | { ok: false; error: string }>;
}

export function SaveProposalModal({ open, onClose, defaultMarkupPct, netPaise, defaultMarkupPaise, canViewCost, sampleCount = 0, editing, prefill, onSave }: Props) {
  const money = useMoney();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  // Prefill from the saved proposal each time the dialog opens.
  useEffect(() => {
    if (!open || !editing) return;
    setName(editing.customerName && editing.customerName !== 'Unknown customer' ? editing.customerName : '');
    setEmail(editing.customerEmail ?? ''); setPhone(editing.customerPhone ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editing?.code]);
  useEffect(() => {
    if (!open || editing || !prefill) return;
    setName((v) => v || prefill.name); setEmail((v) => v || prefill.email); setPhone((v) => v || prefill.phone);
  }, [open, editing, prefill]);
  const [markup, setMarkup] = useState(String(defaultMarkupPct));
  // The agency's markup arrives after first render; follow it until the agent edits the field.
  const [markupTouched, setMarkupTouched] = useState(false);
  useEffect(() => { if (!markupTouched) setMarkup(String(defaultMarkupPct)); }, [defaultMarkupPct, markupTouched]);
  const [busy, setBusy] = useState(false);
  // `updated` is fixed at save time: after a first save the trip has a proposal, so `editing` turns on.
  const [result, setResult] = useState<{ id: string; code: string; shareToken: string; updated: boolean } | null>(null);
  const [mail, setMail] = useState<'idle' | 'sending' | 'sent'>('idle');
  // Sharing the link from here (copy, WhatsApp, email) marks a draft as Sent.
  const markSent = () => { if (result) void markProposalSentAction(result.id); };
  const [error, setError] = useState<string | null>(null);

  const markupPct = Math.max(0, Math.min(100, parseFloat(markup) || 0));
  const typed = canViewCost && markupTouched;
  // Live preview: customer total = net + markup (same basis-point maths as the server).
  const margin = typed ? Math.floor((netPaise * Math.round(markupPct * 100)) / 10000) : defaultMarkupPaise;
  const previewTotal = netPaise + margin;
  // The margin is shown as total minus net (each rounded to whole rupees), so the three figures add up.

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null); setBusy(true);
    // When editing, an emptied field clears it on the lead; a new proposal leaves blanks unset.
    let r: Awaited<ReturnType<Props['onSave']>>;
    try {
      r = await onSave({ customer: { name: name || 'Unknown customer', email: email || (editing ? '' : undefined), phone: phone || (editing ? '' : undefined) }, markupPct: typed ? markupPct : undefined });
    } catch (err) {
      console.error('[save-proposal]', err);
      const msg = 'We couldn\u2019t save. Check your connection and try again.';
      setError(msg);
      toast.error('Save failed', msg);
      return;
    } finally {
      setBusy(false);
    }
    if (r.ok) {
      setResult({ id: r.id, code: r.code, shareToken: r.shareToken, updated: !!editing });
      toast.success(editing ? `${r.code} updated` : `Proposal saved as ${r.code}`, editing ? 'The customer link is the same and now shows the new version.' : 'Share the link with your customer to track their response.');
    } else {
      setError(r.error);
      toast.error('Save failed', r.error);
    }
  }

  function reset() { setName(''); setEmail(''); setPhone(''); setMarkup(String(defaultMarkupPct)); setMarkupTouched(false); setResult(null); setError(null); setBusy(false); setMail('idle'); onClose(); }

  async function emailCustomer() {
    if (!result || !email) return;
    setMail('sending');
    try {
      const r = await emailProposalToCustomerAction(result.id, email);
      if (r.ok) { setMail('sent'); toast.success('Proposal emailed', `Sent to ${email}. Replies come to your agency email.`); return; }
      toast.error('Email not sent', r.error);
    } catch {
      toast.error('Email not sent', 'Check your connection and try again, or copy the link.');
    }
    setMail('idle');
  }

  const shareUrl = result ? `${typeof window !== 'undefined' ? window.location.origin : ''}/p/${result.shareToken}` : '';
  const customerFirstName = (name || 'there').split(/\s+/)[0];

  // Pre-built share messages
  const whatsappText = result ? `Hi ${customerFirstName}, here's the trip we just put together for you (${result.code}). Tap to view, accept, or request changes:\n\n${shareUrl}` : '';
  const emailSubject = result ? `Your trip proposal · ${result.code}` : '';
  const emailBody    = result ? `Hi ${customerFirstName},\n\nHere is the trip proposal we just put together for you (${result.code}).\n\nView, accept, or request changes here:\n${shareUrl}\n\nLet me know if you'd like any tweaks.\n\nWarm regards,` : '';

  function waUrl() {
    const phoneClean = waNumber(phone);
    if (phoneClean) return `https://wa.me/${phoneClean}?text=${encodeURIComponent(whatsappText)}`;
    return `https://wa.me/?text=${encodeURIComponent(whatsappText)}`;
  }
  function mailtoUrl() {
    const to = email ? encodeURIComponent(email) : '';
    return `mailto:${to}?subject=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(emailBody)}`;
  }

  return (
    <Dialog open={open} onClose={reset} title={result ? (result.updated ? 'Proposal updated' : 'Proposal saved') : editing ? `Save changes to ${editing.code}` : 'Save proposal'} size="md">
      {!result ? (
        <form onSubmit={submit} className="space-y-4">
          <p className="text-sm text-[rgb(var(--text-secondary))]">{editing ? 'This updates the saved proposal. The customer link stays the same.' : 'Customer details (optional — you can fill these later from the lead page).'}</p>
          {editing?.status === 'ACCEPTED' && <p role="status" className="rounded-md bg-amber-50 text-amber-800 px-3 py-2 text-xs">The customer already accepted this proposal. If you change the trip or the price, they&apos;ll need to accept it again.</p>}
          <div><Label>Customer name</Label><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Rakesh Mehta" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><Label>Email</Label><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="rakesh@example.com" /></div>
            <div><Label>WhatsApp / phone</Label><Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 9XXXXXXXXX" /></div>
          </div>

          {sampleCount > 0 && (
            <p role="status" className="rounded-md border border-amber-200 bg-amber-50 text-amber-800 px-3 py-2 text-xs">
              {sampleCount === 1 ? '1 item has an indicative price' : `${sampleCount} items have indicative prices`}, not a live rate. The customer sees it marked &ldquo;Indicative price&rdquo;, and it can&apos;t be booked until you replace it.
            </p>
          )}

          {/* Markup override + live preview (owner and ops only: counsellors don't see margin) */}
          {canViewCost ? (
            <div className="rounded-md border border-border-subtle bg-surface-2 p-3 space-y-2">
              <div className="flex items-center gap-3">
                <Percent className="w-4 h-4 text-crimson-700" aria-hidden />
                <Label htmlFor="proposal-markup" className="!mb-0 flex-1">Agency markup this proposal</Label>
                <div className="flex items-center gap-1.5">
                  <Input id="proposal-markup" type="number" value={markup} onChange={(e) => { setMarkupTouched(true); setMarkup(e.target.value); }} step="any" min={0} max={100} className="w-20 h-8 text-sm" />
                  <span className="text-sm text-[rgb(var(--text-secondary))]">%</span>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center pt-2 border-t border-border-subtle/40">
                <div><p className="label">Net cost</p><p className="money text-sm text-ink">{money(netPaise)}</p></div>
                <div><p className="label">Your margin</p><p className="money text-sm text-success-600">{money(Math.round(previewTotal / 100) * 100 - Math.round(netPaise / 100) * 100)}</p></div>
                <div><p className="label">Customer pays</p><p className="money text-sm font-bold text-crimson-900">{money(previewTotal)}</p></div>
              </div>
            </div>
          ) : (
            <div className="rounded-md border border-border-subtle bg-surface-2 p-3 flex items-center justify-between gap-3">
              <p className="text-sm text-[rgb(var(--text-secondary))]">Customer pays <span className="block text-xs">Your agency&apos;s markup is included.</span></p>
              <p className="money text-base font-bold text-crimson-900">{money(previewTotal)}</p>
            </div>
          )}

          {error && <div className="rounded-md bg-danger-100 text-danger-500 px-3 py-2 text-sm">{error}</div>}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={reset}>Cancel</Button>
            <Button type="submit" disabled={busy} className="gap-2">{busy ? <><Spinner size="sm" className="text-white" />Saving…</> : editing ? 'Save changes' : 'Save proposal'}</Button>
          </div>
        </form>
      ) : (
        <div className="space-y-5">
          <div className="rounded-md bg-success-100 text-success-500 px-3 py-2 text-sm inline-flex items-center gap-2">
            <Check className="w-4 h-4" /> {result.updated ? 'Updated' : 'Saved as'} <strong className="font-mono">{result.code}</strong>
          </div>

          <div>
            <Label>Customer share link</Label>
            <div className="flex items-center gap-2">
              <Input value={shareUrl} readOnly className="font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
              <Button size="icon" variant="secondary" onClick={() => { navigator.clipboard.writeText(shareUrl).then(() => { toast.success('Link copied'); markSent(); }, () => toast.error('Could not copy', 'Select the link and copy it by hand.')); }} aria-label="Copy link" title="Copy link">
                <Copy className="w-4 h-4" />
              </Button>
            </div>
            <p className="text-xs text-[rgb(var(--text-secondary))] mt-1.5">They don't need to log in. The proposal shows as Opened on the Proposals page when they view it (your own previews don't count).</p>
          </div>

          {/* Share buttons */}
          <div>
            <Label>Share now</Label>
            <div className="grid grid-cols-2 gap-2">
              <a href={waUrl()} onClick={markSent} target="_blank" rel="noreferrer" className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-md bg-[#107C41] text-white text-sm font-semibold hover:bg-[#0B6334] transition-colors">
                <MessageCircle className="w-4 h-4" />WhatsApp
              </a>
              <a href={mailtoUrl()} onClick={markSent} className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-md bg-action-500 text-white text-sm font-semibold hover:bg-action-600 transition-colors">
                <Mail className="w-4 h-4" />Email
              </a>
            </div>
            {email && (
              <Button type="button" variant="secondary" className="w-full mt-2 gap-2" onClick={emailCustomer} disabled={mail !== 'idle'}>
                {mail === 'sending' ? <><Spinner size="sm" />Sending…</> : mail === 'sent' ? <><Check className="w-4 h-4" />Emailed to {email}</> : <><Mail className="w-4 h-4" />Email it to {email} from us</>}
              </Button>
            )}
            <p className="text-xs text-[rgb(var(--text-secondary))] mt-1.5">{email ? 'The Email button above opens your own mail app instead.' : 'Enter the customer\u2019s email above to send it from here, or use your own mail app.'}</p>
            {phone && <p className="text-xs text-[rgb(var(--text-secondary))] mt-1.5">WhatsApp will open <span className="font-mono">{phone}</span> with a pre-filled message.</p>}
            {!phone && <p className="text-xs text-[rgb(var(--text-secondary))] mt-1.5">No phone entered &mdash; WhatsApp will let you pick a contact.</p>}
          </div>

          <div className="flex justify-between gap-2 pt-2 border-t border-border-subtle">
            <ButtonLink href={`/p/${result.shareToken}`} target="_blank" rel="noreferrer" variant="ghost" className="gap-1.5"><ExternalLink className="w-4 h-4" />Preview as customer</ButtonLink>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={reset}>Close</Button>
              <ButtonLink href="/proposals" external variant="primary">Go to Proposals</ButtonLink>
            </div>
          </div>
        </div>
      )}
    </Dialog>
  );
}
