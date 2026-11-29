'use server';
import { saveProposal, updateProposal } from '@/lib/db/proposals';
import type { Itinerary } from '@/lib/itinerary/types';
import { revalidatePath } from 'next/cache';
import { errSummary } from '@/lib/observability';

export async function saveProposalAction(args: {
  itinerary: Itinerary;
  customer?: { name?: string; email?: string; phone?: string };
  markupPct?: number;
  /** Set when the builder is editing a saved proposal: it is updated, not duplicated. */
  proposalId?: string;
}): Promise<{ ok: true; id: string; code: string; shareToken: string } | { ok: false; error: string }> {
  try {
    const r = await (args.proposalId ? updateProposal : saveProposal)({
      proposalId: args.proposalId!,
      itinerary: args.itinerary,
      customerName: args.customer?.name,
      customerEmail: args.customer?.email,
      customerPhone: args.customer?.phone,
      markupPct: args.markupPct,
    });
    revalidatePath('/proposals');
    revalidatePath('/leads');
    revalidatePath('/dashboard');
    return { ok: true, id: r.id, code: r.code, shareToken: r.shareToken };
  } catch (e: any) {
    console.error('[saveProposalAction]', errSummary(e));
    // Our own messages are written for agents; database errors are not (and can name the server).
    return { ok: false, error: /^PrismaClient/.test(e?.name ?? '') || !e?.message ? 'Could not save the trip. Try again in a minute.' : e.message };
  }
}
