'use server';
// A draft quote shared with the customer (WhatsApp, email or copied link) becomes "Sent", so the
// dashboard can list quotes that were sent but not opened, and the team's sent counts are right.
import { revalidatePath } from 'next/cache';
import { db } from '@/lib/db/client';
import { checkPermission, proposalScope } from '@/lib/auth/permissions';

export async function markProposalSentAction(code: string): Promise<void> {
  const perm = await checkPermission('trip.build');
  if (!perm.ok || !code) return;
  const { actor } = perm;
  const r = await db.proposal.updateMany({
    where: { code, agencyId: actor.agencyId, status: 'DRAFT', ...proposalScope(actor) },
    data: { status: 'SENT', sentAt: new Date() },
  });
  if (r.count > 0) { revalidatePath('/dashboard'); revalidatePath('/proposals'); revalidatePath('/leads'); }
}
