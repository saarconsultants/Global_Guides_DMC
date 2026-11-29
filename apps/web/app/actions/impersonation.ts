'use server';
import { redirect } from 'next/navigation';
import { db } from '@/lib/db/client';
import { getSession } from '@/lib/auth/session';
import { requireSuperAdmin, getActor } from '@/lib/auth/ctx';
import { adminAudit } from '@/lib/db/audit';

// Super-admin: look at the agency-side app as a given agency. Look-only: every write is refused
// while impersonating (lib/auth/permissions.ts). Start and exit are written to the audit log.
export async function viewAsAgencyAction(agencyId: string) {
  const admin = await requireSuperAdmin();
  const a = await db.agency.findUnique({ where: { id: agencyId }, select: { id: true } });
  if (!a) return;
  const s = await getSession();
  s.impersonatingAgencyId = a.id;
  await s.save();
  await adminAudit(admin, { action: 'agency.viewAs', agencyId: a.id });
  redirect('/dashboard');
}

// Stop impersonating and return to the platform admin.
export async function exitImpersonationAction() {
  const actor = await getActor();
  const s = await getSession();
  const was = s.impersonatingAgencyId;
  s.impersonatingAgencyId = undefined;
  await s.save();
  if (was && actor?.role === 'SUPER_ADMIN') await adminAudit(actor, { action: 'agency.viewAsExit', agencyId: was });
  redirect('/admin');
}
