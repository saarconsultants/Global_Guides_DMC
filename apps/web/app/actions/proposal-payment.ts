'use server';
// The deposit a customer pays online for a proposal (Proposal.depositPaise). Blank = the full price.
// Anyone who may build trips, on proposals they can see (counsellors: their own).

import { revalidatePath } from 'next/cache';
import { db } from '@/lib/db/client';
import { checkPermission, proposalScope } from '@/lib/auth/permissions';
import { parseDepositPaise } from '@/lib/db/customer-payments';

export async function setProposalDepositAction(proposalId: string, text: string): Promise<{ ok: true; depositPaise: number | null } | { ok: false; error: string }> {
  const r = await checkPermission('trip.build');
  if (!r.ok) return { ok: false, error: r.error };
  const p = await db.proposal.findFirst({ where: { id: String(proposalId), agencyId: r.actor.agencyId, ...proposalScope(r.actor) }, select: { id: true, status: true, pricePaise: true, shareToken: true } });
  if (!p) return { ok: false, error: 'Proposal not found.' };
  if (p.status === 'DECLINED' || p.status === 'SUPERSEDED') return { ok: false, error: 'This proposal can no longer be paid online.' };
  const d = parseDepositPaise(text, p.pricePaise);
  if (!d.ok) return d;
  await db.proposal.update({ where: { id: p.id }, data: { depositPaise: d.depositPaise } });
  revalidatePath('/proposals');
  revalidatePath(`/p/${p.shareToken}`);
  return { ok: true, depositPaise: d.depositPaise === null ? null : Number(d.depositPaise) };
}
