'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Input, Label } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toast';
import { confirmEmailChangeAction, requestEmailChangeAction } from '@/app/actions/auth';

/** Two steps: new email + current password, then the 6-digit code we email to the new address. */
export function ChangeEmailForm({ needsCurrent = true }: { needsCurrent?: boolean }) {
  const router = useRouter();
  const [newEmail, setNewEmail] = useState('');
  const [current, setCurrent] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fail = { ok: false as const, error: 'Something went wrong. Check your connection and try again.' };

  async function sendCode() {
    setError(null);
    setBusy(true);
    const r = await requestEmailChangeAction({ newEmail, current }).catch(() => fail);
    setBusy(false);
    if (r.ok) { setSent(true); setCode(''); } else setError(r.error);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!sent) return sendCode();
    setError(null);
    setBusy(true);
    const r = await confirmEmailChangeAction({ newEmail, current, code }).catch(() => fail);
    setBusy(false);
    if (!r.ok) { setError(r.error ?? fail.error); return; }
    toast.success('Sign-in email changed', `Use ${newEmail} next time you sign in.`);
    setSent(false); setNewEmail(''); setCurrent(''); setCode('');
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <Label htmlFor="email-new" required>New sign-in email</Label>
        <Input id="email-new" type="email" value={newEmail} onChange={(e) => { setNewEmail(e.target.value); setSent(false); }} required maxLength={200} />
      </div>
      {needsCurrent && (
        <div>
          <Label htmlFor="email-current" required>Current password</Label>
          <Input id="email-current" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
        </div>
      )}
      {sent && (
        <div>
          <p role="status" className="mb-3 text-[13px] text-[rgb(var(--text-secondary))]">We&apos;ve emailed a 6-digit code to <span className="font-semibold text-ink">{newEmail}</span>. It works for 10 minutes.</p>
          <div className="flex items-center justify-between">
            <Label htmlFor="email-code" required>Code from the email</Label>
            <button type="button" onClick={sendCode} disabled={busy} className="text-xs font-bold text-crimson-700 hover:underline mb-1.5 min-h-6 disabled:opacity-50">Send a new code</button>
          </div>
          <Input id="email-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} required autoFocus placeholder="6-digit code" className="font-mono tracking-[0.3em] text-lg" />
        </div>
      )}
      {error && <p role="alert" className="rounded-md bg-danger-100 text-danger-500 px-3 py-2 text-sm">{error}</p>}
      <div className="flex justify-end pt-2">
        <Button type="submit" disabled={busy}>{busy ? (sent ? 'Saving…' : 'Sending code…') : sent ? 'Change email' : 'Email me a code'}</Button>
      </div>
    </form>
  );
}
