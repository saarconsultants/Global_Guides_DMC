'use client';
import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Check, MessageSquare, Loader2, X } from 'lucide-react';
import { ACCEPT_EVENT } from './accept-cta';

type Mode = null | 'accept' | 'changes' | 'decline';
type Payload = { action: 'ACCEPT' } | { action: 'REQUEST_CHANGES'; message: string } | { action: 'DECLINE'; reason?: string };

/**
 * Accept / Ask for changes / Decline. `canAccept` is false on an expired quote: the customer can still
 * ask for changes (a fresh quote) or decline, and the server refuses an expired acceptance anyway.
 */
export function ResponseButtons({ token, accent = '#C9A24A', accentText = '#081428', canAccept = true }: { token: string; accent?: string; accentText?: string; canAccept?: boolean }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [mode, setMode] = useState<Mode>(null);
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [changesSent, setChangesSent] = useState(false);
  const honeypot = useRef<HTMLInputElement>(null);
  const triggers = useRef<HTMLDivElement>(null);
  const acceptPanel = useRef<HTMLDivElement>(null);

  // Opening the confirmation (from here, the top stub or the phone bar) moves focus to it, so keyboard and
  // screen-reader users land on it. The panel, not the Confirm button: a held Enter must not confirm.
  useEffect(() => {
    if (mode === 'accept') acceptPanel.current?.focus({ preventScroll: true });
  }, [mode]);

  // The top stub and the phone bar jump here and open the confirmation.
  useEffect(() => {
    if (!canAccept) return;
    const open = () => { setMode('accept'); setError(null); };
    window.addEventListener(ACCEPT_EVENT, open);
    return () => window.removeEventListener(ACCEPT_EVENT, open);
  }, [canAccept]);

  function close() {
    const was = mode;
    setMode(null); setError(null); setMessage('');
    // Put keyboard focus back on the button that opened the panel (else the first one).
    requestAnimationFrame(() => (triggers.current?.querySelector<HTMLButtonElement>(`[data-mode="${was}"]`) ?? triggers.current?.querySelector('button'))?.focus());
  }

  async function send(payload: Payload) {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/p/${token}/respond`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, company: honeypot.current?.value || undefined }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setError(typeof data?.error === 'string' ? data.error : "We couldn't send that just now. Please try again.");
        setSubmitting(false);
        return;
      }
      if (payload.action === 'REQUEST_CHANGES') {
        setChangesSent(true);
        setSubmitting(false);
        close();
      } else {
        // The page re-renders with the accepted/declined banner; keep the button disabled meanwhile.
        startTransition(() => router.refresh());
      }
    } catch {
      setError("We couldn't reach the server. Please check your connection and try again.");
      setSubmitting(false);
    }
  }

  const errorBox = error && (
    <p role="alert" className="rounded-md bg-[rgb(var(--on,255_255_255)/0.15)] border border-[rgb(var(--on,255_255_255)/0.3)] px-3 py-2 text-sm">{error}</p>
  );
  const hidden = (
    <div aria-hidden className="absolute -left-[9999px] w-px h-px overflow-hidden">
      <label>Company<input ref={honeypot} type="text" name="company" tabIndex={-1} autoComplete="off" /></label>
    </div>
  );
  const cancel = (
    <button type="button" disabled={submitting} onClick={close} className="min-h-11 px-4 rounded-md text-sm font-semibold hover:bg-[rgb(var(--on,255_255_255)/0.1)] disabled:opacity-50">Cancel</button>
  );

  if (mode === 'accept') {
    return (
      <div ref={acceptPanel} tabIndex={-1} role="group" aria-label="Accept this proposal" className="mt-6 rounded-md bg-[rgb(var(--on,255_255_255)/0.1)] border border-[rgb(var(--on,255_255_255)/0.2)] p-4 text-sm space-y-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-[rgb(var(--on,255_255_255)/0.7)]">
        <p>By accepting, you confirm you're happy with the plan and price. Your travel agent will reach out to collect payment details and confirm bookings.</p>
        {errorBox}
        <div className="flex flex-wrap gap-2 justify-end">
          {cancel}
          <button type="button" disabled={submitting} onClick={() => send({ action: 'ACCEPT' })} className="min-h-11 px-5 rounded-md text-sm font-semibold bg-success-600 hover:bg-success-600/90 text-white inline-flex items-center gap-1.5 disabled:opacity-70 disabled:cursor-not-allowed">
            {submitting ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Check className="w-4 h-4" aria-hidden />} {submitting ? 'Confirming…' : 'Confirm acceptance'}
          </button>
        </div>
      </div>
    );
  }

  if (mode === 'changes' || mode === 'decline') {
    const changes = mode === 'changes';
    const empty = message.trim().length === 0;
    return (
      <div role="group" aria-label={changes ? 'Ask for changes' : 'Decline this proposal'} className="relative mt-6 rounded-md bg-[rgb(var(--on,255_255_255)/0.1)] border border-[rgb(var(--on,255_255_255)/0.2)] p-4 text-sm space-y-3">
        {hidden}
        <label htmlFor="customer-message" className="block">
          {changes ? "Tell us what you'd like to change and we'll send you an updated proposal." : 'Sorry this one is not right for you. Tell us why if you like (optional), so we can do better.'}
        </label>
        <textarea
          id="customer-message" autoFocus value={message} maxLength={changes ? 2000 : 1000} onChange={(e) => setMessage(e.target.value)}
          placeholder={changes ? 'For example: a different hotel in Paris, fewer activities, July dates instead of June' : 'For example: the dates no longer work for us'}
          className="w-full h-24 rounded-md p-3 text-sm bg-[rgb(var(--on,255_255_255)/0.1)] border border-[rgb(var(--on,255_255_255)/0.3)] text-current placeholder:text-[rgb(var(--on,255_255_255)/0.7)] focus:outline-none focus:ring-2 focus:ring-[rgb(var(--on,255_255_255)/0.7)]"
        />
        {errorBox}
        <div className="flex flex-wrap gap-2 justify-end">
          {cancel}
          {changes ? (
            <button type="button" disabled={submitting || empty} onClick={() => send({ action: 'REQUEST_CHANGES', message: message.trim() })} style={{ background: accent, color: accentText }} className="min-h-11 px-5 rounded-md text-sm font-semibold hover:opacity-90 inline-flex items-center gap-1.5 disabled:opacity-60 disabled:cursor-not-allowed">
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <MessageSquare className="w-4 h-4" aria-hidden />} {submitting ? 'Sending…' : 'Send to your agent'}
            </button>
          ) : (
            <button type="button" disabled={submitting} onClick={() => send({ action: 'DECLINE', reason: message.trim() || undefined })} className="min-h-11 px-5 rounded-md text-sm font-semibold bg-white text-ink hover:bg-white/90 inline-flex items-center gap-1.5 disabled:opacity-60 disabled:cursor-not-allowed">
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <X className="w-4 h-4" aria-hidden />} {submitting ? 'Sending…' : 'Decline this proposal'}
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="mt-6 space-y-3">
      {changesSent && (
        <p role="status" className="rounded-md bg-[rgb(var(--on,255_255_255)/0.15)] border border-[rgb(var(--on,255_255_255)/0.3)] px-4 py-3 text-sm inline-flex items-center gap-2">
          <Check className="w-4 h-4" aria-hidden /> Thanks, your message has been sent. Your travel agent will get back to you with an updated proposal.
        </p>
      )}
      <div ref={triggers} className="flex flex-wrap gap-3">
        {canAccept && (
          <button type="button" data-mode="accept" onClick={() => { setMode('accept'); setError(null); }} style={{ background: accent, color: accentText }} className="min-h-11 px-6 rounded-md text-sm font-semibold hover:opacity-90 inline-flex items-center gap-2 cursor-pointer">
            <Check className="w-4 h-4" aria-hidden /> Accept this proposal
          </button>
        )}
        <button type="button" data-mode="changes" onClick={() => { setMode('changes'); setError(null); }} className="min-h-11 px-6 rounded-md text-sm font-semibold border border-[rgb(var(--on,255_255_255)/0.6)] hover:bg-[rgb(var(--on,255_255_255)/0.1)] inline-flex items-center gap-2 cursor-pointer">
          <MessageSquare className="w-4 h-4" aria-hidden /> {changesSent ? 'Ask for more changes' : canAccept ? 'Ask for changes' : 'Ask for a fresh quote'}
        </button>
        <button type="button" data-mode="decline" onClick={() => { setMode('decline'); setError(null); }} className="min-h-11 px-4 rounded-md text-sm font-semibold hover:bg-[rgb(var(--on,255_255_255)/0.1)] underline underline-offset-2 cursor-pointer">
          Decline
        </button>
      </div>
    </div>
  );
}
