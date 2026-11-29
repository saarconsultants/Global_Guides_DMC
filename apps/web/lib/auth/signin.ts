// Server-only sign-in pieces shared by app/actions/auth.ts and app/actions/team.ts.
// Kept out of the 'use server' files on purpose: anything exported from those becomes a public
// server action, and startSession must never be callable from the browser.

import bcrypt from 'bcryptjs';
import { randomInt } from 'node:crypto';
import { headers } from 'next/headers';
import { after } from 'next/server';
import { db } from '@/lib/db/client';
import { getSession } from './session';
import { emailIsLive, sendEmail } from '@/lib/email/resend';
import { hit, clientIp } from '@/lib/rate-limit';

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const SUSPENDED = 'Your agency is suspended. Contact the platform admin.';
export const TOO_MANY = 'Too many tries. Wait 15 minutes and try again, or sign in with an email code.';
/** A fixed cost-10 hash, compared when the email has no account so the reply takes the same time. */
export const DUMMY_HASH = '$2a$10$FzWp9JkzPoy8Wedw6KpGFeH3F9VMPTD8n7wQUWaB.IM/zXhX5ArQe';
/** How long after an email-code sign-in Change password skips the current password. */
export const CODE_LOGIN_GRACE_MS = 15 * 60_000;

export async function callerIp(): Promise<string> {
  return clientIp(await headers());
}

/** Starts the session cookie for `user`. `viaCode` marks an email-code sign-in (forgot-password path). */
export async function startSession(
  user: { id: string; agencyId: string | null; role: string; email: string; name: string | null; sessionVersion: number },
  opts: { viaCode?: boolean } = {},
): Promise<{ ok: true; redirectTo: string }> {
  const s = await getSession();
  s.userId = user.id;
  s.sv = user.sessionVersion;
  s.agencyId = user.agencyId ?? undefined;
  s.role = user.role as any;
  s.email = user.email;
  s.name = user.name ?? undefined;
  s.codeLoginAt = opts.viaCode ? Date.now() : undefined;
  s.impersonatingAgencyId = undefined;
  await s.save();

  await db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });

  return { ok: true, redirectTo: user.role === 'SUPER_ADMIN' ? '/admin' : '/dashboard' };
}

// ── 6-digit codes sent by email (sign-in, sign-up, team invites) ──
const CODE_TTL_MS = 10 * 60_000;
const CODE_MAX_TRIES = 5;
const RESEND_GAP_MS = 60_000;
const CODES_PER_HOUR = 5;

const COPY = {
  login:  { subject: (c: string) => `${c} is your Global Guides sign-in code`, intro: 'Your Global Guides DMC sign-in code is' },
  signup: { subject: (c: string) => `${c} is your Global Guides email code`, intro: 'Enter this code to confirm your email and create your agency on Global Guides DMC:' },
  invite: { subject: (c: string) => `${c} is your Global Guides email code`, intro: 'Enter this code to confirm your email and join your team on Global Guides DMC:' },
  email:  { subject: (c: string) => `${c} is your Global Guides email code`, intro: 'Enter this code to make this your new sign-in email on Global Guides DMC:' },
} as const;

/**
 * Creates a code for `email` and emails it when `send` is true (login sends only to existing accounts,
 * but every request counts toward the limits so the reply is the same for every address).
 * Limits: one code a minute and 5 an hour per email, 20 an hour per IP.
 */
export async function issueCode(email: string, kind: keyof typeof COPY, send: boolean): Promise<{ ok: true } | { ok: false; error: string }> {
  const live = emailIsLive();
  if (!live && process.env.NODE_ENV === 'production') {
    return { ok: false, error: kind === 'login' ? 'Sign-in by email code isn’t switched on yet. Use your password.' : 'Email isn’t switched on yet, so we can’t send the code. Contact Global Guides.' };
  }
  if (!(await hit(`code:ip:${await callerIp()}`, 20, 3600)).ok) return { ok: false, error: 'Too many codes asked from this network. Try again in an hour.' };

  await db.loginCode.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 86_400_000) } } });   // housekeeping
  const recent = await db.loginCode.findMany({ where: { email, createdAt: { gt: new Date(Date.now() - 3600_000) } }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } });
  if (recent[0] && Date.now() - recent[0].createdAt.getTime() < RESEND_GAP_MS) return { ok: false, error: 'A code was just sent. Wait a minute before asking for another.' };
  if (recent.length >= CODES_PER_HOUR) return { ok: false, error: 'Too many codes asked for this email. Try again in an hour.' };

  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  await db.loginCode.create({ data: { email, codeHash: await bcrypt.hash(code, 8), expiresAt: new Date(Date.now() + CODE_TTL_MS) } });
  if (!send) return { ok: true };
  if (!live) { console.log(`[email-code] DEV ONLY, no RESEND_API_KEY: ${kind} code for ${email} is ${code}`); return { ok: true }; }
  const c = COPY[kind];
  const tail = 'It works for 10 minutes. If you didn’t ask for it, ignore this email: nothing happens without the code.';
  const deliver = () => sendEmail({
    to: email,
    subject: c.subject(code),
    text: `${c.intro} ${code}\n\n${tail}`,
    html: `<div style="font-family:Arial,sans-serif;color:#111"><p>${c.intro}</p><p style="font-size:28px;font-weight:bold;letter-spacing:6px;margin:12px 0">${code}</p><p>${tail}</p></div>`,
  });
  // Sign-in codes go out after the reply, so an address with an account answers as fast as one without.
  if (kind === 'login') {
    after(() => deliver().catch((e) => console.error('[email-code] send failed:', (e as Error)?.message)));
    return { ok: true };
  }
  try {
    await deliver();
  } catch {
    return { ok: false, error: 'The email could not be sent. Try again in a minute.' };
  }
  return { ok: true };
}

/** Checks a code for `email`. The try is counted before the compare, so parallel guesses can't skip the limit. Deletes the email's codes on success. */
export async function checkCode(email: string, rawCode: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const WRONG = 'That code is wrong or has expired. Check it, or ask for a new one.';
  const code = rawCode.replace(/\D/g, '');
  if (!(await hit(`codeverify:ip:${await callerIp()}`, 30, 900)).ok) return { ok: false, error: TOO_MANY };
  const row = await db.loginCode.findFirst({ where: { email, expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' } });
  if (!row || code.length !== 6) return { ok: false, error: WRONG };
  const { attempts } = await db.loginCode.update({ where: { id: row.id }, data: { attempts: { increment: 1 } }, select: { attempts: true } });
  if (attempts > CODE_MAX_TRIES) return { ok: false, error: 'Too many wrong tries. Ask for a new code.' };
  if (!(await bcrypt.compare(code, row.codeHash))) return { ok: false, error: WRONG };
  await db.loginCode.deleteMany({ where: { email } });
  return { ok: true };
}

/**
 * Team invites need a code sent to the invited address, so only the person who reads that inbox can
 * join. With email switched off in production no code can be sent; the link (shown only to owners)
 * is then the only proof.
 */
export function inviteNeedsCode(): boolean {
  return emailIsLive() || process.env.NODE_ENV !== 'production';
}
