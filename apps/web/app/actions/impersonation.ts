'use server';
import { redirect } from 'next/navigation';
import { db } from '@/lib/db/client';
import { getSession } from '@/lib/auth/session';
import { requireSuperAdmin } from '@/lib/auth/ctx';
import { adminAudit } from '@/lib/db/audit';

// Super-admin: start viewing the agency-side app scoped to a given agency.
export async function viewAsAgencyAction(agencyId: string) {
  const actor = await requireSuperAdmin();
  const a = await db.agency.findUnique({ where: { id: agencyId }, select: { id: true } });
  if (!a) return;
  await adminAudit(actor, { action: 'agency.viewAs.start', agencyId: a.id });
  const s = await getSession();
  s.impersonatingAgencyId = a.id;
  await s.save();
  redirect('/dashboard');
}

// Stop impersonating and return to the platform admin.
export async function exitImpersonationAction() {
  const s = await getSession();
  if (s.impersonatingAgencyId && s.userId) await adminAudit({ userId: s.userId, email: s.email }, { action: 'agency.viewAs.end', agencyId: s.impersonatingAgencyId });
  s.impersonatingAgencyId = undefined;
  await s.save();
  redirect('/admin');
}
