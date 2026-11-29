'use server';
import bcrypt from 'bcryptjs';
import { db } from '@/lib/db/client';
import { after } from 'next/server';
import { redirect } from 'next/navigation';
import { getSession, destroySession } from '@/lib/auth/session';
import { requireActor } from '@/lib/auth/ctx';
import { assertCanWrite } from '@/lib/auth/permissions';
import { hit, resetHits } from '@/lib/rate-limit';
import { notifyPlatform, sendNotification } from '@/lib/email/notify';
import { appUrl } from '@/lib/flags';
import {
  EMAIL_RE, SUSPENDED, TOO_MANY, DUMMY_HASH, CODE_LOGIN_GRACE_MS,
  callerIp, startSession, issueCode, checkCode,
} from '@/lib/auth/signin';

type SignInResult = { ok: true; redirectTo: string } | { ok: false; error: string };

export async function loginAction(args: { email: string; password: string }): Promise<SignInResult> {
  const email = String(args.email ?? '').trim().toLowerCase();
  const password = String(args.password ?? '');
  // Counted for every address, known or not, so the limit says nothing about which emails exist.
  const [byEmail, byIp] = await Promise.all([hit(`login:email:${email}`, 8, 900), hit(`login:ip:${await callerIp()}`, 50, 900)]);
  if (!byEmail.ok || !byIp.ok) return { ok: false, error: TOO_MANY };

  const user = email ? await db.user.findUnique({ where: { email }, include: { agency: true } }) : null;
  // One message for both cases, and the same bcrypt work, so the form can't reveal which emails have accounts.
  const WRONG = 'That email and password don’t match. Check both and try again.';
  const ok = await bcrypt.compare(password, user?.passwordHash || DUMMY_HASH);
  if (!user || !user.passwordHash || !ok) return { ok: false, error: WRONG };
  if (user.agency && user.agency.status === 'SUSPENDED') return { ok: false, error: SUSPENDED };
  if (!user.emailVerifiedAt) return { ok: false, error: 'Confirm your email first: choose “Sign in with an email code instead” and enter the code we send you.' };
  await resetHits(`login:email:${email}`);
  return startSession(user);
}

/** Emails a sign-in code. Answers the same whether or not the email has an account. */
export async function requestLoginCodeAction(args: { email: string }): Promise<{ ok: true } | { ok: false; error: string }> {
  const email = String(args.email ?? '').trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return { ok: false, error: 'Enter a valid email address.' };
  const user = await db.user.findUnique({ where: { email }, include: { agency: true } });
  // No account (or a suspended agency): count the request, send nothing, say nothing.
  return issueCode(email, 'login', !!user && user.agency?.status !== 'SUSPENDED');
}

export async function verifyLoginCodeAction(args: { email: string; code: string }): Promise<SignInResult> {
  const email = String(args.email ?? '').trim().toLowerCase();
  const checked = await checkCode(email, String(args.code ?? ''));
  if (!checked.ok) return checked;
  const user = await db.user.findUnique({ where: { email }, include: { agency: true } });
  if (!user) return { ok: false, error: 'That code is wrong or has expired. Check it, or ask for a new one.' };
  if (user.agency && user.agency.status === 'SUSPENDED') return { ok: false, error: SUSPENDED };
  // The code proves the address.
  if (!user.emailVerifiedAt) await db.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date() } });
  await resetHits(`login:email:${email}`);
  return startSession(user, { viaCode: true });
}

/** True for 15 minutes after an email-code sign-in: Change password then skips the current password. */
async function recentCodeLogin(): Promise<boolean> {
  const s = await getSession();
  return !!s.codeLoginAt && Date.now() - s.codeLoginAt < CODE_LOGIN_GRACE_MS;
}

/**
 * Any signed-in user changes their own password. The current one must be right, unless they signed
 * in with an email code in the last 15 minutes (the forgot-password path). Signs out other devices.
 */
// Returns a result instead of throwing: thrown messages are hidden from the browser in production.
export async function changeOwnPasswordAction(formData: FormData): Promise<{ ok: boolean; error?: string }> {
  const actor = await requireActor();
  if (actor.impersonating) return { ok: false, error: 'Stop viewing as this agency to change your password.' };
  const current = String(formData.get('current') ?? '');
  const password = String(formData.get('password') ?? '');
  const confirm = String(formData.get('confirm') ?? '');
  if (password.length < 8) return { ok: false, error: 'The new password must be at least 8 characters.' };
  if (password.length > 200) return { ok: false, error: 'The new password is too long.' };
  if (password !== confirm) return { ok: false, error: "The two new passwords don't match." };
  const skipCurrent = await recentCodeLogin();
  if (!skipCurrent) {
    if (!(await hit(`pwchange:user:${actor.userId}`, 10, 900)).ok) return { ok: false, error: TOO_MANY };
    if (!current) return { ok: false, error: 'Enter your current password. If you’ve forgotten it, sign out and use “Forgot?” on the sign-in page.' };
    if (password === current) return { ok: false, error: 'The new password must be different from the current one.' };
    const user = await db.user.findUnique({ where: { id: actor.userId }, select: { passwordHash: true } });
    if (!user?.passwordHash || !(await bcrypt.compare(current, user.passwordHash))) {
      return { ok: false, error: 'Your current password is not right.' };
    }
  }
  const updated = await db.user.update({
    where: { id: actor.userId },
    data: { passwordHash: await bcrypt.hash(password, 10), sessionVersion: { increment: 1 } },
    select: { sessionVersion: true, email: true, name: true },
  });
  // Other devices are now signed out; keep this one signed in.
  const s = await getSession();
  s.sv = updated.sessionVersion;
  s.codeLoginAt = undefined;
  await s.save();
  await sendNotification({ template: 'password_changed', to: updated.email, data: { name: updated.name ?? undefined } });
  return { ok: true };
}

/** Own display name (shown on proposals you own and in the team list). */
export async function updateProfileAction(formData: FormData): Promise<{ ok: boolean; error?: string }> {
  const actor = await requireActor();
  try { assertCanWrite(actor); } catch (e) { return { ok: false, error: (e as Error).message }; }
  const name = String(formData.get('name') ?? '').trim().replace(/\s+/g, ' ');
  if (!name) return { ok: false, error: 'Enter your name.' };
  if (name.length > 80) return { ok: false, error: 'Keep your name under 80 characters.' };
  const emailNotifications = formData.get('emailNotifications') === 'on';
  await db.user.update({ where: { id: actor.userId }, data: { name, emailNotifications } });
  const s = await getSession();
  s.name = name;
  await s.save();
  return { ok: true };
}

// ── Changing your own sign-in email: password (or a recent code sign-in), then a code sent to the new address ──

/** The current password is checked on both steps: a code alone is not enough, because other forms can email a code to any address. */
async function emailChangeGate(current: string): Promise<{ ok: true; actor: Awaited<ReturnType<typeof requireActor>> } | { ok: false; error: string }> {
  const actor = await requireActor();
  if (actor.impersonating) return { ok: false, error: 'Stop viewing as this agency to change your email.' };
  if (await recentCodeLogin()) return { ok: true, actor };
  if (!(await hit(`pwchange:user:${actor.userId}`, 10, 900)).ok) return { ok: false, error: TOO_MANY };
  const user = await db.user.findUnique({ where: { id: actor.userId }, select: { passwordHash: true } });
  if (!current || !user?.passwordHash || !(await bcrypt.compare(current, user.passwordHash))) return { ok: false, error: 'Your current password is not right.' };
  return { ok: true, actor };
}

export async function requestEmailChangeAction(args: { newEmail: string; current: string }): Promise<{ ok: true } | { ok: false; error: string }> {
  const newEmail = String(args.newEmail ?? '').trim().toLowerCase();
  if (!EMAIL_RE.test(newEmail) || newEmail.length > 200) return { ok: false, error: 'Enter a valid email address.' };
  const g = await emailChangeGate(String(args.current ?? ''));
  if (!g.ok) return g;
  if (newEmail === g.actor.email.toLowerCase()) return { ok: false, error: 'That is already your sign-in email.' };
  if (await db.user.findUnique({ where: { email: newEmail }, select: { id: true } })) return { ok: false, error: 'That email already has a Global Guides account. Use a different one.' };
  return issueCode(newEmail, 'email', true);
}

export async function confirmEmailChangeAction(args: { newEmail: string; current: string; code: string }): Promise<{ ok: boolean; error?: string }> {
  const newEmail = String(args.newEmail ?? '').trim().toLowerCase();
  if (!EMAIL_RE.test(newEmail)) return { ok: false, error: 'Enter a valid email address.' };
  const g = await emailChangeGate(String(args.current ?? ''));
  if (!g.ok) return g;
  const checked = await checkCode(newEmail, String(args.code ?? ''));
  if (!checked.ok) return checked;
  const old = await db.user.findUnique({ where: { id: g.actor.userId }, select: { email: true, name: true } });
  try {
    await db.user.update({ where: { id: g.actor.userId }, data: { email: newEmail, emailVerifiedAt: new Date() } });
  } catch {
    return { ok: false, error: 'That email already has a Global Guides account. Use a different one.' };
  }
  const s = await getSession();
  s.email = newEmail;
  await s.save();
  // Tell the old address, in case this wasn't the account's owner.
  if (old) await sendNotification({ template: 'email_changed', to: old.email, data: { name: old.name ?? undefined, newEmail } });
  return { ok: true };
}

// ── Self sign-up: details + email code, then the agency is created ──

interface SignupArgs { agencyName: string; contact?: string; name: string; email: string; password: string; website?: string }

function cleanSignup(args: SignupArgs): { ok: true; v: { agencyName: string; contact: string; name: string; email: string; password: string } } | { ok: false; error: string } {
  const agencyName = String(args.agencyName ?? '').trim().replace(/\s+/g, ' ');
  const contact = String(args.contact ?? '').trim();
  const name = String(args.name ?? '').trim().replace(/\s+/g, ' ');
  const email = String(args.email ?? '').trim().toLowerCase();
  const password = String(args.password ?? '');
  if (!agencyName || agencyName.length > 120) return { ok: false, error: 'Enter your agency name (up to 120 characters).' };
  if (!name || name.length > 80) return { ok: false, error: 'Enter your name (up to 80 characters).' };
  if (contact.length > 30) return { ok: false, error: 'That phone number is too long.' };
  if (!EMAIL_RE.test(email) || email.length > 200) return { ok: false, error: 'Enter a valid email address.' };
  if (password.length < 8 || password.length > 200) return { ok: false, error: 'Password must be at least 8 characters.' };
  return { ok: true, v: { agencyName, contact, name, email, password } };
}

const EXISTS = 'An account with this email already exists. Sign in instead, or use “Forgot?” on the sign-in page.';

/** Step 1: check the details and email a 6-digit code to prove the address. Creates nothing yet. */
export async function requestSignupCodeAction(args: SignupArgs): Promise<{ ok: true } | { ok: false; error: string }> {
  if (args.website) return { ok: true };   // honeypot: bots fill the hidden field; pretend it worked
  const c = cleanSignup(args);
  if (!c.ok) return c;
  if (!(await hit(`signup:ip:${await callerIp()}`, 10, 3600)).ok) return { ok: false, error: 'Too many sign-ups from this network. Try again in an hour.' };
  // Same answer whether or not the email has an account: an existing owner gets a "you already have an
  // account" email instead of a code, so this form can't be used to find out who is registered.
  const exists = !!(await db.user.findUnique({ where: { email: c.v.email }, select: { id: true } }));
  const r = await issueCode(c.v.email, 'signup', !exists);
  if (r.ok && exists) await sendNotification({ template: 'account_exists', to: c.v.email, data: {} });
  return r;
}

function slugify(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 48) || `agency-${Date.now().toString(36)}`;
}

/** Step 2: check the code, then create the agency and its owner together and sign in. */
export async function signupAgencyAction(args: SignupArgs & { code: string }): Promise<SignInResult> {
  if (args.website) return { ok: false, error: 'That code is wrong or has expired. Check it, or ask for a new one.' };
  const c = cleanSignup(args);
  if (!c.ok) return c;
  const { agencyName, contact, name, email, password } = c.v;
  const checked = await checkCode(email, String(args.code ?? ''));
  if (!checked.ok) return checked;
  if (await db.user.findUnique({ where: { email }, select: { id: true } })) return { ok: false, error: EXISTS };

  const passwordHash = await bcrypt.hash(password, 10);
  const base = slugify(agencyName);
  // The agency code is the next GGN number and the slug must be free; a clash with a sign-up at the
  // same moment fails on the unique index (P2002), so try again with fresh values.
  let created: { agency: { id: string; code: string }; user: Awaited<ReturnType<typeof db.user.create>> } | null = null;
  for (let attempt = 0; attempt < 5 && !created; attempt++) {
    const last = await db.agency.findFirst({ where: { code: { startsWith: 'GGN' } }, orderBy: { code: 'desc' }, select: { code: true } });
    const code = `GGN${String((parseInt(last?.code.slice(3) ?? '0', 10) || 0) + 1 + attempt).padStart(6, '0')}`;
    const slugTaken = attempt > 0 || !!(await db.agency.findUnique({ where: { slug: base }, select: { id: true } }));
    const slug = slugTaken ? `${base.slice(0, 42)}-${Date.now().toString(36).slice(-5)}` : base;
    try {
      created = await db.$transaction(async (tx) => {
        const agency = await tx.agency.create({
          data: { code, slug, name: agencyName, contact: contact || null, email, status: 'ACTIVE', markupPct: 15, primaryColor: '#0369A1', accentColor: '#C9A24A' },
          select: { id: true, code: true },
        });
        // The code above proved the address, so the owner is created already verified.
        const user = await tx.user.create({ data: { email, name, passwordHash, role: 'AGENCY_OWNER', agencyId: agency.id, emailVerifiedAt: new Date() } });
        return { agency, user };
      });
    } catch (e: any) {
      if (e?.code !== 'P2002') throw e;
      if (await db.user.findUnique({ where: { email }, select: { id: true } })) return { ok: false, error: EXISTS };
    }
  }
  if (!created) return { ok: false, error: 'We couldn’t create your agency just now. Try again in a minute.' };

  const { agency } = created;
  // Emails go out after the reply, so a slow mail server never delays opening the workspace.
  after(async () => {
    await notifyPlatform(
      `New agency sign-up: ${agencyName}`,
      [`A new agency signed up and confirmed its email.`, '', `Agency: ${agencyName} (${agency.code})`, `Owner: ${name}`, `Email: ${email}`, contact ? `Phone: ${contact}` : '', '', `Open it: ${appUrl()}/admin/agencies/${agency.id}`].filter((l, i, a) => l || a[i - 1]).join('\n'),
    );
    await sendNotification({ template: 'welcome', to: email, data: { name, agencyName, code: agency.code } });
  });
  return startSession(created.user);
}

/** Sign out. A server action (POST, checked by Next to come from this site), never a plain link. */
export async function logoutAction(): Promise<void> {
  await destroySession();
  redirect('/login');
}
