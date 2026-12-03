'use client';
import { SUPPORT_EMAIL, SUPPORT_PHONE, SUPPORT_PHONE_LABEL, SUPPORT_WHATSAPP } from '@/lib/contact';
import { useState, useTransition } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { AuthShell } from '@/components/auth/auth-shell';
import { Input, Label } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { loginAction, requestLoginCodeAction, verifyLoginCodeAction } from '@/app/actions/auth';
import { Dialog } from '@/components/ui/dialog';
import { Eye, EyeOff, Mail, MessageCircle, Phone } from 'lucide-react';

/** Only go back to a page on this site. */
const safeNext = (next: string | null) => (next?.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\') ? next : null);

export default function LoginPage() {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [forgotOpen, setForgotOpen] = useState(false);
  // Sign in with a password, or with a 6-digit code sent by email.
  const [mode, setMode] = useState<'password' | 'code'>('password');
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [sending, setSending] = useState(false);
  const [checking, setChecking] = useState(false);
  // Came through "Forgot?": after the code sign-in, go straight to setting a new password.
  const [fromForgot, setFromForgot] = useState(false);

  const go = (redirectTo: string) => start(() => router.push((safeNext(params.get('next')) ?? redirectTo) as any));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (mode === 'code' && !codeSent) return sendCode();
    setChecking(true);
    const r = await (mode === 'password' ? loginAction({ email, password }) : verifyLoginCodeAction({ email, code }))
      .catch(() => ({ ok: false as const, error: 'Something went wrong. Check your connection and try again.' }));
    setChecking(false);
    if (!r.ok) setError(r.error);
    else if (mode === 'code' && fromForgot && r.redirectTo === '/dashboard') start(() => router.push('/settings/account?newPassword=1' as any));
    else go(r.redirectTo);
  }

  async function sendCode() {
    setError(null);
    setSending(true);
    const r = await requestLoginCodeAction({ email }).catch(() => ({ ok: false as const, error: 'The code could not be sent. Try again.' }));
    setSending(false);
    if (r.ok) { setCodeSent(true); setCode(''); } else setError(r.error);
  }

  function switchMode(m: 'password' | 'code') { setMode(m); setError(null); setCodeSent(false); setCode(''); if (m === 'password') setFromForgot(false); }

  return (
    <>
    <AuthShell
      panelTitle="Quote, send and book outbound trips under your own brand."
      panelBody="Hotels, transfers and activities in one trip builder, an AI trip planner, and proposals your customers can accept in one tap."
      panelExtra={
        <div className="grid grid-cols-3 gap-3 max-w-md">
          <div className="rounded-md bg-white/10 border border-white/15 px-3 py-2.5"><div className="label text-white/70">Quote</div><div className="text-[13px] font-bold mt-0.5">under 10 min</div></div>
          <div className="rounded-md bg-white/10 border border-white/15 px-3 py-2.5"><div className="label text-white/70">Share</div><div className="text-[13px] font-bold mt-0.5">WhatsApp link</div></div>
          <div className="rounded-md bg-white/10 border border-white/15 px-3 py-2.5"><div className="label text-white/70">Track</div><div className="text-[13px] font-bold mt-0.5">every open</div></div>
        </div>
      }
      title="Welcome back"
      subtitle="Sign in to your agency workspace."
      footer={<>New to Global Guides? <Link href="/signup" className="hit-area text-crimson-700 hover:underline font-medium">Create your agency</Link></>}
    >
            <form onSubmit={submit} className="space-y-4">
              <div>
                <Label htmlFor="login-email" required>Email</Label>
                <Input id="login-email" type="email" autoComplete="email" value={email} onChange={(e) => { setEmail(e.target.value); if (codeSent) setCodeSent(false); }} required placeholder="you@agency.com" />
              </div>
              {mode === 'code' ? (
                codeSent && (
                  <div>
                    <p role="status" className="mb-3 text-[13px] text-[rgb(var(--text-secondary))]">If <span className="font-semibold text-ink">{email}</span> has an account, we&apos;ve emailed it a 6-digit code. It works for 10 minutes.</p>
                    <div className="flex items-center justify-between">
                      <Label htmlFor="login-code" required>Code</Label>
                      <button type="button" onClick={sendCode} disabled={sending} className="text-xs font-bold text-crimson-700 hover:underline mb-1.5 disabled:opacity-50">{sending ? 'Sending…' : 'Send a new code'}</button>
                    </div>
                    <Input id="login-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} required autoFocus placeholder="6-digit code" className="font-mono tracking-[0.3em] text-lg" />
                  </div>
                )
              ) : (
              <div>
                <div className="flex items-center justify-between">
                  <Label htmlFor="login-pwd" required>Password</Label>
                  <button type="button" onClick={() => setForgotOpen(true)} className="inline-flex items-center min-h-6 hit-area text-xs font-bold text-crimson-700 hover:underline mb-1.5">Forgot?</button>
                </div>
                <div className="relative">
                  <Input id="login-pwd" type={showPwd ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required className="pr-12" />
                  <button type="button" onClick={() => setShowPwd(!showPwd)} className="absolute right-0.5 top-1/2 -translate-y-1/2 h-10 w-10 inline-flex items-center justify-center rounded-md text-[rgb(var(--text-tertiary))] hover:text-navy-700 cursor-pointer" aria-label={showPwd ? 'Hide password' : 'Show password'}>
                    {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              )}
              {error && <div role="alert" className="rounded-md bg-danger-100 text-danger-500 px-3 py-2 text-sm animate-in slide-in-from-top-1 fade-in duration-200">{error}</div>}
              <Button type="submit" disabled={pending || sending || checking} size="lg" className="w-full gap-2">
                {pending || checking ? <><Spinner size="sm" className="text-white" />Signing in…</> : sending ? <><Spinner size="sm" className="text-white" />Sending code…</> : mode === 'code' && !codeSent ? 'Email me a code' : 'Sign in'}
              </Button>
              <button type="button" onClick={() => switchMode(mode === 'password' ? 'code' : 'password')} className="w-full min-h-10 text-sm font-semibold text-crimson-700 hover:underline">
                {mode === 'password' ? 'Sign in with an email code instead' : 'Use my password instead'}
              </button>
            </form>
    </AuthShell>

      <Dialog open={forgotOpen} onClose={() => setForgotOpen(false)} title="Forgot your password?" size="sm">
        <div className="space-y-4 text-sm text-ink">
          <div>
            <p className="font-bold">Sign in with an email code, then set a new password</p>
            <p className="mt-1 text-[rgb(var(--text-secondary))]">We email you a 6-digit code. After you sign in with it, you go straight to a page where you choose a new password. You won&apos;t need the old one.</p>
            <Button size="sm" variant="secondary" className="mt-2" onClick={() => { setForgotOpen(false); switchMode('code'); setFromForgot(true); }}>Email me a code</Button>
          </div>
          <div>
            <p className="font-bold">Not getting the email?</p>
            <p className="mt-1 text-[rgb(var(--text-secondary))]">Check your spam folder. Team members can also ask their agency owner to set a new password in Settings › Team. Agency owners can contact Global Guides:</p>
            <div className="mt-2 flex flex-col gap-1.5">
              <a href={`${SUPPORT_WHATSAPP}?text=Hi%2C%20I%20can%E2%80%99t%20sign%20in%20to%20my%20agency%20account.`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 min-h-6 font-semibold text-crimson-700 hover:underline"><MessageCircle className="w-4 h-4" />WhatsApp {SUPPORT_PHONE_LABEL}</a>
              <a href={`tel:${SUPPORT_PHONE}`} className="inline-flex items-center gap-2 min-h-6 font-semibold text-crimson-700 hover:underline"><Phone className="w-4 h-4" />Call {SUPPORT_PHONE_LABEL}</a>
              <a href={`mailto:${SUPPORT_EMAIL}?subject=Can%E2%80%99t%20sign%20in`} className="inline-flex items-center gap-2 min-h-6 font-semibold text-crimson-700 hover:underline"><Mail className="w-4 h-4" />{SUPPORT_EMAIL}</a>
            </div>
            <p className="mt-2 text-xs text-[rgb(var(--text-tertiary))]">Mon–Sat · 9 AM – 7 PM IST</p>
          </div>
          <div className="flex justify-end pt-2 border-t border-border-subtle">
            <Button variant="ghost" onClick={() => setForgotOpen(false)}>Close</Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
