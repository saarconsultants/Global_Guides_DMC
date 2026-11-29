'use server';
import { reviseProposal } from '@/lib/db/proposals';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

// Create a revised version of a proposal and jump straight to editing it.
export async function reviseProposalAction(sourceId: string) {
  // Refused (null) for a booked or already replaced version; a race with another tab throws: both just refresh the list.
  const r = await reviseProposal(sourceId).catch((e) => { console.error('[reviseProposalAction]', e); return null; });
  revalidatePath('/proposals');
  if (r) redirect(`/itinerary/${r.id}/customize`);
}
