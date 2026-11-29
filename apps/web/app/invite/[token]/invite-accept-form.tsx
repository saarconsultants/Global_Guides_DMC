'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Input, Label } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { Eye, EyeOff } from 'lucide-react';
import { acceptInviteAction, requestInviteCodeAction } from '@/app/actions/team';

/** Name + password, and (when email is on) a 6-digit code sent to the invited address. */
export function InviteAcceptForm({ token, email, agencyName, roleName, needsCode }: { token: string; email: string; agencyName: string; roleName: string; needsCode: boolean }) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const fail = { ok: false as const, error: 'Something went wrong. Check your connection and try again.' };

  async function sendCode() {
    setError(null);
    setBusy(true);
    const r = await requestInviteCodeAction(token).catch(() => fail);
    setBusy(false);
    if (r.ok) { setCodeSent(true); setCode(''); } else setError(r.error);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (needsCode && !codeSent) return sendCode();
    setError(null);
    setBusy(true);
    const r = await acceptInviteAction(token, { name, password, code }).catch(() => fail);
    setBusy(false);
    if (r.ok) start(() => router.push(r.redirectTo as any));
    else setError(r.error);
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="rounded-md bg-surface-2 px-3 py-2 text-xs text-[rgb(var(--text-secondary))]">
        Joining <strong className="text-ink">{agencyName}</strong> as <strong className="text-ink">{roleName}</strong>
      </div>
      <div><Label htmlFor="inv-email">Email</Label><Input id="inv-email" value={email} readOnly autoComplete="username" className="font-mono text-sm bg-surface-2" /></div>
      <div><Label htmlFor="inv-name" required>Your name</Label><Input id="inv-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} autoComplete="name" placeholder="e.g. Priya Sharma" /></div>
      <div>
        <Label htmlFor="inv-pwd" required>Set a password</Label>
        <div className="relative">
          <Input id="inv-pwd" type={showPwd ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} autoComplete="new-password" className="pr-12" placeholder="At least 8 characters" />
          <button type="button" onClick={() => setShowPwd(!showPwd)} aria-label={showPwd ? 'Hide password' : 'Show password'} className="absolute right-0.5 top-1/2 -translate-y-1/2 h-10 w-10 inline-flex items-center justify-center text-[rgb(var(--text-tertiary))] hover:text-navy-700 cursor-pointer">
            {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        </div>
      </div>
      {needsCode && codeSent && (
        <div>
          <p role="status" className="mb-3 text-[13px] text-[rgb(var(--text-secondary))]">We&apos;ve emailed a 6-digit code to <span className="font-semibold text-ink">{email}</span>. It works for 10 minutes.</p>
          <div className="flex items-center justify-between">
            <Label htmlFor="inv-code" required>Code from the email</Label>
            <button type="button" onClick={sendCode} disabled={busy} className="text-xs font-bold text-crimson-700 hover:underline mb-1.5 min-h-6 disabled:opacity-50">Send a new code</button>
          </div>
          <Input id="inv-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} required autoFocus placeholder="6-digit code" className="font-mono tracking-[0.3em] text-lg" />
        </div>
      )}
      {error && <div role="alert" className="rounded-md bg-danger-100 text-danger-500 px-3 py-2 text-sm">{error}</div>}
      <Button type="submit" disabled={pending || busy} className="w-full gap-2">
        {pending ? <><Spinner size="sm" className="text-white" />Opening your workspace…</>
          : busy ? <><Spinner size="sm" className="text-white" />{needsCode && !codeSent ? 'Sending code…' : 'Creating account…'}</>
          : needsCode && !codeSent ? 'Email me a code' : 'Accept & sign in'}
      </Button>
      {needsCode && !codeSent && <p className="text-xs text-[rgb(var(--text-secondary))]">To keep your account safe, we email a code to {email} to confirm it&apos;s you.</p>}
    </form>
  );
}
