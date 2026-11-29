'use server';
import { requireAgency } from '@/lib/auth/ctx';
import { countUnread, listNotifications, markReadForUser } from '@/lib/db/notifications';
import { revalidatePath } from 'next/cache';

/** Marks the notifications the person saw in the bell as read (not older ones they never saw). */
export async function markReadAction(ids: string[]) {
  if (!Array.isArray(ids) || !ids.every((i) => typeof i === 'string')) return;
  const actor = await requireAgency();
  // View as agency is look-only: opening the bell must not mark the agency's notifications read for its staff.
  if (actor.impersonating) return;
  await markReadForUser(actor.agencyId, actor.userId, ids);
  revalidatePath('/dashboard');
  revalidatePath('/leads');
  revalidatePath('/proposals');
}

/** Fresh bell contents, polled by the bell while the tab is visible. */
export async function getNotificationsAction() {
  const actor = await requireAgency();
  const [unread, items] = await Promise.all([
    countUnread(actor.agencyId, actor.userId),
    listNotifications(actor.agencyId, actor.userId, 15),
  ]);
  return {
    unread,
    items: items.map((n) => ({ id: n.id, kind: n.kind, title: n.title, body: n.body, href: n.href, readAt: n.readAt?.toISOString() ?? null, createdAt: n.createdAt.toISOString() })),
  };
}
