// Notification helpers. Emit() is called from server actions / routes when
// something happens that the agency team should see in the bell.

import { after } from 'next/server';
import { db } from './client';

export interface EmitArgs {
  agencyId: string;
  userId?: string | null;        // null = agency-wide
  kind: string;
  title: string;
  body?: string | null;
  href?: string | null;
}

/**
 * Writes bell entries. A personal one (userId) goes to that user; an agency-wide one (userId null) gets
 * one row per owner and ops member, so each person's read state is their own (opening the bell no
 * longer marks a new website lead as read for the whole team). Counsellors only get personal ones,
 * because they only see their own leads and proposals.
 */
export async function emitNotification(a: EmitArgs) {
  try {
    const row = { agencyId: a.agencyId, kind: a.kind, title: a.title, body: a.body ?? null, href: a.href ?? null };
    if (a.userId) { await db.notification.create({ data: { ...row, userId: a.userId } }); return; }
    const staff = await db.user.findMany({ where: { agencyId: a.agencyId, role: { in: ['AGENCY_OWNER', 'OPS'] } }, select: { id: true } });
    if (staff.length) await db.notification.createMany({ data: staff.map((u) => ({ ...row, userId: u.id })) });
    else await db.notification.create({ data: { ...row, userId: null } });
  } catch (e) {
    // Never let a notification failure break the calling flow.
    console.error('[emitNotification]', e);
  }
}

/** Runs slow follow-up work (emails) after the response is sent; outside a request it just runs. Never throws. */
export function later(task: () => Promise<unknown>): void {
  const safe = () => task().catch((e) => console.error('[later]', (e as Error)?.message));
  try { after(safe); } catch { void safe(); }
}

export async function listNotifications(agencyId: string, userId: string, limit = 25) {
  return db.notification.findMany({
    where: { agencyId, OR: [{ userId }, { userId: null }] },
    orderBy: { createdAt: 'desc' },
    take: limit,
  });
}

export async function countUnread(agencyId: string, userId: string): Promise<number> {
  return db.notification.count({
    where: { agencyId, OR: [{ userId }, { userId: null }], readAt: null },
  });
}

export async function markAllReadForUser(agencyId: string, userId: string) {
  await db.notification.updateMany({
    where: { agencyId, OR: [{ userId }, { userId: null }], readAt: null },
    data: { readAt: new Date() },
  });
}
