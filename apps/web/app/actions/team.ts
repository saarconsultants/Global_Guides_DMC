'use server';
import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { db } from '@/lib/db/client';
import { checkPermission } from '@/lib/auth/permissions';
import { revalidatePath } from 'next/cache';
import { sendNotification } from '@/lib/email/notify';
import { emitNotification } from '@/lib/db/notifications';
import { roleLabel } from '@/lib/labels';
import { EMAIL_RE, SUSPENDED, checkCode, inviteNeedsCode, issueCode, startSession } from '@/lib/auth/signin';

// All actions return { ok, error } instead of throwing: thrown messages are hidden from the browser in production.
type Result = { ok: true; message?: string } | { ok: false; error: string };

const VALID_ROLES = ['COUNSELLOR', 'OPS', 'AGENCY_OWNER'] as const;
const INVITE_DAYS = 7;

export async function createInviteAction(formData: FormData): Promise<Result> {
  const r = await checkPermission('team.manage');
  if (!r.ok) return r;
  const actor = r.actor;

  const email = String(formData.get('email') ?? '').trim().toLowerCase();
  const role  = String(formData.get('role') ?? 'COUNSELLOR');
  if (!EMAIL_RE.test(email)) return { ok: false, error: 'Enter a valid email address.' };
  if (!VALID_ROLES.includes(role as any)) return { ok: false, error: 'Choose a role.' };

  const existing = await db.user.findUnique({ where: { email }, select: { agencyId: true } });
  if (existing) return { ok: false, error: existing.agencyId === actor.agencyId ? 'That person is already on your team.' : 'That email already has a Global Guides account, so it can’t be invited. Ask them to use a different email.' };

  const token = randomBytes(24).toString('base64url');
  const expiresAt = new Date(Date.now() + INVITE_DAYS * 86_400_000);
  // One live invite per person: inviting again replaces the old link.
  await db.$transaction([
    db.invite.deleteMany({ where: { agencyId: actor.agencyId, email, acceptedAt: null } }),
    db.invite.create({ data: { agencyId: actor.agencyId, email, role, token, expiresAt } }),
  ]);

  const agency = await db.agency.findUnique({ where: { id: actor.agencyId }, select: { id: true, name: true, logoUrl: true, primaryColor: true, supportEmail: true, email: true, supportPhone: true } });
  const sent = agency
    ? await sendNotification({
        template: 'team_invite', to: email, agency, replyTo: actor.email,
        data: { agencyName: agency.name, roleLabel: roleLabel(role), inviterName: actor.name, expiresAt, href: `/invite/${token}` },
      })
    : { status: 'SKIPPED' as const };
  revalidatePath('/settings/team');
  return {
    ok: true,
    message: sent.status === 'SENT'
      ? `We emailed the invite to ${email}. The link works for ${INVITE_DAYS} days.`
      : sent.status === 'SKIPPED'
        ? 'Email is switched off, so copy the link from Pending invites and send it yourself.'
        : 'The invite email could not be sent. Copy the link from Pending invites and send it yourself.',
  };
}

export async function revokeInviteAction(inviteId: string): Promise<Result> {
  const r = await checkPermission('team.manage');
  if (!r.ok) return r;
  await db.invite.deleteMany({ where: { id: inviteId, agencyId: r.actor.agencyId, acceptedAt: null } });
  revalidatePath('/settings/team');
  return { ok: true };
}

export async function removeTeamMemberAction(userId: string): Promise<Result> {
  const r = await checkPermission('team.manage');
  if (!r.ok) return r;
  if (userId === r.actor.userId) return { ok: false, error: 'You can’t remove yourself.' };
  try {
    // Tenant-scoped: an owner can only remove members of their own agency. Their session ends on the next request.
    const removed = await db.user.deleteMany({ where: { id: userId, agencyId: r.actor.agencyId, role: { not: 'SUPER_ADMIN' } } });
    if (removed.count === 0) return { ok: false, error: 'That team member could not be found.' };
  } catch {
    return { ok: false, error: 'This person has proposals or bookings linked to them, so they can’t be removed yet.' };
  }
  revalidatePath('/settings/team');
  return { ok: true };
}

/** Owner changes a teammate's role. Takes effect on their next page load (getActor reads the role from the database). */
export async function changeMemberRoleAction(userId: string, formData: FormData): Promise<Result> {
  const r = await checkPermission('team.manage');
  if (!r.ok) return r;
  // Not your own role: an agency always keeps the owner who is making the change.
  if (userId === r.actor.userId) return { ok: false, error: 'You can’t change your own role.' };
  const role = String(formData.get('role') ?? '');
  if (!VALID_ROLES.includes(role as any)) return { ok: false, error: 'Choose a role.' };
  const updated = await db.user.updateMany({ where: { id: userId, agencyId: r.actor.agencyId, role: { not: 'SUPER_ADMIN' } }, data: { role } });
  if (updated.count === 0) return { ok: false, error: 'That team member could not be found.' };
  revalidatePath('/settings/team');
  return { ok: true, message: `Their role is now ${role === 'AGENCY_OWNER' ? 'Co-owner' : roleLabel(role)}. It applies from their next page.` };
}

/** Agency owner sets a new password for a teammate who has forgotten theirs. Signs the teammate out everywhere. */
export async function resetMemberPasswordAction(userId: string, formData: FormData): Promise<Result> {
  const r = await checkPermission('team.manage');
  if (!r.ok) return r;
  if (userId === r.actor.userId) return { ok: false, error: 'To change your own password, use My account in Settings.' };

  const password = String(formData.get('password') ?? '');
  const confirm = String(formData.get('confirm') ?? '');
  if (password.length < 8) return { ok: false, error: 'The new password must be at least 8 characters.' };
  if (password !== confirm) return { ok: false, error: "The two passwords don't match." };

  const passwordHash = await bcrypt.hash(password, 10);
  const updated = await db.user.updateMany({
    where: { id: userId, agencyId: r.actor.agencyId, role: { not: 'SUPER_ADMIN' } },
    data: { passwordHash, sessionVersion: { increment: 1 } },
  });
  if (updated.count === 0) return { ok: false, error: 'That team member could not be found.' };
  const member = await db.user.findUnique({ where: { id: userId }, select: { email: true, name: true } });
  if (member) await sendNotification({ template: 'password_changed', to: member.email, data: { name: member.name ?? undefined } });
  revalidatePath('/settings/team');
  return { ok: true };
}

// ── Accepting an invite (no sign-in: the invite link plus a code sent to the invited email) ──

async function liveInvite(token: string) {
  const invite = await db.invite.findUnique({ where: { token }, include: { agency: { select: { status: true } } } });
  if (!invite || invite.acceptedAt) return { ok: false as const, error: 'This invite has already been used or was withdrawn. Ask the agency owner for a new one.' };
  if (invite.expiresAt < new Date()) return { ok: false as const, error: 'This invite has expired. Ask the agency owner to send a new one.' };
  if (invite.agency.status === 'SUSPENDED') return { ok: false as const, error: SUSPENDED };
  return { ok: true as const, invite };
}

/** Emails a 6-digit code to the invited address. */
export async function requestInviteCodeAction(token: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const v = await liveInvite(String(token ?? ''));
  if (!v.ok) return v;
  return issueCode(v.invite.email, 'invite', true);
}

export async function acceptInviteAction(token: string, args: { name: string; password: string; code?: string }): Promise<{ ok: true; redirectTo: string } | { ok: false; error: string }> {
  const v = await liveInvite(String(token ?? ''));
  if (!v.ok) return v;
  const invite = v.invite;

  const name = String(args.name ?? '').trim().replace(/\s+/g, ' ').slice(0, 80);
  const password = String(args.password ?? '');
  if (!name) return { ok: false, error: 'Enter your name.' };
  if (password.length < 8 || password.length > 200) return { ok: false, error: 'Password must be at least 8 characters.' };
  if (inviteNeedsCode()) {
    const checked = await checkCode(invite.email, String(args.code ?? ''));
    if (!checked.ok) return checked;
  }
  if (await db.user.findUnique({ where: { email: invite.email }, select: { id: true } })) {
    return { ok: false, error: 'An account with this email already exists. Sign in instead.' };
  }

  const passwordHash = await bcrypt.hash(password, 10);
  let user;
  try {
    user = await db.$transaction(async (tx) => {
      // Claim the invite first, so two tabs can't both use it.
      const claimed = await tx.invite.updateMany({ where: { id: invite.id, acceptedAt: null }, data: { acceptedAt: new Date() } });
      if (claimed.count === 0) throw new Error('used');
      return tx.user.create({ data: { email: invite.email, name, passwordHash, role: invite.role, agencyId: invite.agencyId, emailVerifiedAt: new Date() } });
    });
  } catch {
    return { ok: false, error: 'This invite has already been used. Sign in instead.' };
  }
  if (user.agencyId) await emitNotification({ agencyId: user.agencyId, kind: 'TEAM_JOINED', title: `${user.name ?? user.email} joined the team`, href: '/settings/team' });
  return startSession(user);
}
