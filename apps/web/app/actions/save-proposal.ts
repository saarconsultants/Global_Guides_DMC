'use server';
import { saveProposal, updateProposal } from '@/lib/db/proposals';
import type { Itinerary } from '@/lib/itinerary/types';
import { revalidatePath } from 'next/cache';

export async function saveProposalAction(args: {
  itinerary: Itinerary;
  customer?: { name?: string; email?: string; phone?: string };
  markupPct?: number;
  /** Set when the builder is editing a saved proposal: it is updated, not duplicated. */
  proposalId?: string;
  /** The lead this trip was started from: the new quote is added to it instead of a new lead. */
  leadId?: string;
}): Promise<{ ok: true; id: string; code: string; shareToken: string } | { ok: false; error: string }> {
  try {
    const r = await (args.proposalId ? updateProposal : saveProposal)({
      proposalId: args.proposalId!,
      itinerary: args.itinerary,
      customerName: args.customer?.name,
      customerEmail: args.customer?.email,
      customerPhone: args.customer?.phone,
      markupPct: args.markupPct,
      leadId: args.leadId,
    });
    revalidatePath('/proposals');
    revalidatePath('/leads');
    revalidatePath('/dashboard');
    return { ok: true, id: r.id, code: r.code, shareToken: r.shareToken };
  } catch (e: any) {
    console.error('[saveProposalAction]', e);
    return { ok: false, error: e?.message ?? 'Failed to save' };
  }
}
