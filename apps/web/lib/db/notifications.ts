// Notification helpers. Emit() is called from server actions / routes when
// something happens that the agency team should see in the bell.

import { db } from './client';

export interface EmitArgs {
  agencyId: string;
  userId?: string | null;        // null = agency-wide
  kind: string;
  title: string;
  body?: string | null;
  href?: string | null;
}

export async function emitNotification(a: EmitArgs) {
  try {
    const row = { agencyId: a.agencyId, kind: a.kind, title: a.title, body: a.body ?? null, href: a.href ?? null };
    if (a.userId) {
      await db.notification.create({ data: { ...row, userId: a.userId } });
      return;
    }
    // Agency-wide: one row per staff member, so each person's read state is their own.
    const users = await db.user.findMany({ where: { agencyId: a.agencyId }, select: { id: true } });
    if (users.length) await db.notification.createMany({ data: users.map((u) => ({ ...row, userId: u.id })) });
    else await db.notification.create({ data: { ...row, userId: null } });
  } catch (e) {
    // Never let a notification failure break the calling flow.
    console.error('[emitNotification]', e);
  }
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

/** Marks only the given notifications read (the ones the person actually saw). */
export async function markReadForUser(agencyId: string, userId: string, ids: string[]) {
  if (!ids.length) return;
  await db.notification.updateMany({
    where: { id: { in: ids.slice(0, 100) }, agencyId, OR: [{ userId }, { userId: null }], readAt: null },
    data: { readAt: new Date() },
  });
  // housekeeping: read notifications older than 90 days are never shown again (the bell lists the newest few).
  await db.notification.deleteMany({ where: { agencyId, readAt: { lt: new Date(Date.now() - 90 * 86_400_000) } } });
}
