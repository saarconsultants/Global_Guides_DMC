'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { AuthShell } from '@/components/auth/auth-shell';
import { Input, Label } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { requestSignupCodeAction, signupAgencyAction } from '@/app/actions/auth';
import { Route, Palette, ReceiptText, CircleCheck, Eye, EyeOff } from 'lucide-react';

const PERKS = [
  { icon: Route, text: 'Multi-city trip builder with AI suggestions' },
  { icon: Palette, text: 'Proposals branded with your logo and colours' },
  { icon: ReceiptText, text: 'Price summary, refund rules and a day-by-day plan' },
  { icon: CircleCheck, text: 'Turn an accepted proposal into a booking in one click' },
];

export default function SignupPage() {
  const router = useRouter();
  const [agencyName, setAgencyName] = useState('');
  const [contact, setContact] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [website, setWebsite] = useState('');   // honeypot: hidden from people, bots fill it
  // Step 1 sends a 6-digit code to the email; step 2 checks it and creates the agency.
  const [codeSent, setCodeSent] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const details = { agencyName, contact, name, email, password, website };

  async function sendCode() {
    setError(null);
    setBusy(true);
    const r = await requestSignupCodeAction(details).catch(() => ({ ok: false as const, error: 'The code could not be sent. Check your connection and try again.' }));
    setBusy(false);
    if (r.ok) { setCodeSent(true); setCode(''); } else setError(r.error);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!codeSent) return sendCode();
    setError(null);
    setBusy(true);
    const r = await signupAgencyAction({ ...details, code }).catch(() => ({ ok: false as const, error: 'Something went wrong. Check your connection and try again.' }));
    setBusy(false);
    if (r.ok) start(() => router.push(r.redirectTo as any));
    else setError(r.error);
  }

  // Changing a detail after the code was sent goes back to step 1.
  const edit = (set: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => { set(e.target.value); if (codeSent) setCodeSent(false); };

  return (
    <AuthShell
      panelTitle="Build your first proposal in 30 minutes."
      panelBody="Set up your agency once, then quote, share and book trips under your own brand."
      panelExtra={
        <ul className="space-y-2.5 text-sm text-white/85">
          {PERKS.map(({ icon: Icon, text }) => (
            <li key={text} className="flex items-start gap-2.5"><Icon aria-hidden className="w-4 h-4 mt-0.5 shrink-0 text-white/70" />{text}</li>
          ))}
        </ul>
      }
      title="Create your agency"
      subtitle="You'll be the agency owner. You can add team members later."
      footer={<>Already have an account? <Link href="/login" className="text-crimson-700 hover:underline font-medium">Sign in</Link></>}
    >
      <form onSubmit={submit} className="space-y-4">
        <div><Label htmlFor="signup-agency" required>Agency name</Label><Input id="signup-agency" value={agencyName} onChange={edit(setAgencyName)} required maxLength={120} autoComplete="organization" placeholder="e.g. Wandermark Travels Pvt Ltd" /></div>
        <div>
          <Label htmlFor="signup-phone">Agency phone <span className="font-normal text-[rgb(var(--text-tertiary))]">(optional)</span></Label>
          <Input id="signup-phone" type="tel" value={contact} onChange={edit(setContact)} maxLength={30} autoComplete="tel" placeholder="+91 98765 43210" />
        </div>
        <hr className="border-border-subtle" />
        <div><Label htmlFor="signup-name" required>Your name</Label><Input id="signup-name" value={name} onChange={edit(setName)} required maxLength={80} autoComplete="name" /></div>
        <div><Label htmlFor="signup-email" required>Email</Label><Input id="signup-email" type="email" value={email} onChange={edit(setEmail)} required autoComplete="email" placeholder="you@agency.com" /></div>
        <div>
          <Label htmlFor="signup-pwd" required>Password</Label>
          <div className="relative">
            <Input id="signup-pwd" type={showPwd ? 'text' : 'password'} value={password} onChange={edit(setPassword)} required minLength={8} autoComplete="new-password" placeholder="At least 8 characters" className="pr-12" />
            <button type="button" onClick={() => setShowPwd(!showPwd)} aria-label={showPwd ? 'Hide password' : 'Show password'} className="absolute right-0.5 top-1/2 -translate-y-1/2 h-10 w-10 inline-flex items-center justify-center rounded-md text-[rgb(var(--text-tertiary))] hover:text-navy-700 cursor-pointer">
              {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>
        {/* Honeypot: off-screen and skipped by keyboard and screen readers. */}
        <div aria-hidden="true" className="absolute -left-[9999px] w-px h-px overflow-hidden">
          <label>Website<input type="text" name="website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} /></label>
        </div>
        {codeSent && (
          <div>
            <p role="status" className="mb-3 text-[13px] text-[rgb(var(--text-secondary))]">We&apos;ve emailed a 6-digit code to <span className="font-semibold text-ink">{email}</span>. It works for 10 minutes.</p>
            <div className="flex items-center justify-between">
              <Label htmlFor="signup-code" required>Code from the email</Label>
              <button type="button" onClick={sendCode} disabled={busy} className="text-xs font-bold text-crimson-700 hover:underline mb-1.5 min-h-6 disabled:opacity-50">Send a new code</button>
            </div>
            <Input id="signup-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} required autoFocus placeholder="6-digit code" className="font-mono tracking-[0.3em] text-lg" />
          </div>
        )}
        {error && <div role="alert" className="rounded-md bg-danger-100 text-danger-500 px-3 py-2 text-sm">{error}</div>}
        <Button type="submit" disabled={pending || busy} size="lg" className="w-full gap-2">
          {pending ? <><Spinner size="sm" />Opening your workspace…</> : busy ? <><Spinner size="sm" />{codeSent ? 'Creating your agency…' : 'Sending code…'}</> : codeSent ? 'Create agency & sign in' : 'Email me a code'}
        </Button>
        {!codeSent && <p className="text-xs text-[rgb(var(--text-secondary))]">We email you a code to confirm the address before your agency is created.</p>}
      </form>
    </AuthShell>
  );
}
