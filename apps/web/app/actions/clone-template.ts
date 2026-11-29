'use server';
import { db } from '@/lib/db/client';
import { requirePermission } from '@/lib/auth/permissions';
import { composeItineraryAction } from './compose-itinerary';
import type { IntakeForm } from '@/lib/itinerary/types';
import { redirect } from 'next/navigation';
// Compose an Itinerary in-process, persist it as a Draft Proposal,
// then redirect the agent to /itinerary/[id]/customize which hydrates from DB.
import { computeAndRecordCommissions } from '@/lib/db/commissions';
import { createProposalWithCode, genShareToken, priceProposal } from '@/lib/db/proposals';

export async function cloneTemplateAction(templateId: string): Promise<{ proposalId: string }> {
  const actor = await requirePermission('trip.build');
  const tpl = await db.itineraryTemplate.findUnique({ where: { id: templateId } });
  if (!tpl) throw new Error('Template not found');

  // Build a minimal intake form from the template destinations, default 2 adults,
  // departure date = 30 days from today, no flights yet. Compose locally so we get
  // hotels, transfers, days, visa, insurance, prices from mock-inventory.
  const dests = JSON.parse(tpl.destinations) as any[];
  const departureDate = new Date(); departureDate.setDate(departureDate.getDate() + 30);
  const intake: IntakeForm = {
    destinations: dests.map((d) => ({
      cityCode: d.cityCode, cityName: d.cityName, countryCode: d.countryCode ?? '', nights: d.nights ?? 2,
    })),
    leavingFromCode: 'PUN', leavingFromName: 'Pune',
    nationality: 'IN',
    departureDate: departureDate.toISOString().slice(0, 10),
    rooms: [{ adults: 2, children: 0 }],
    starRating: tpl.category === 'LUXURY' ? 5 : tpl.category === 'FAMILY' ? 4 : undefined,
    addTransfers: true,
  };
  // Use the live-Hotelbeds composer so cloned templates also get real hotels
  // (with our 90s cache, repeat clones of the same template don't re-hit the API).
  const it = await composeItineraryAction(intake);

  // Priced like any saved proposal: server-side net, the agency's markup rules, tax and validity.
  // No lead yet: the agent's first save creates it with the customer's details.
  const price = await priceProposal(actor.agencyId, it);
  const proposal = await createProposalWithCode({
    agencyId: actor.agencyId,
    ownerUserId: actor.userId,
    templateId: tpl.id,
    name: tpl.title,
    travelDate: departureDate,
    nationality: intake.nationality,
    travelers: JSON.stringify({ rooms: intake.rooms }),
    destinations: JSON.stringify(it.destinations),
    days: JSON.stringify(it.days),
    visa: JSON.stringify(it.visa),
    insurance: JSON.stringify(it.insurance),
    ...price.record,
    shareToken: genShareToken(),
    status: 'DRAFT',
  });
  await computeAndRecordCommissions(proposal.id);

  return { proposalId: proposal.id };
}

export async function cloneAndRedirectAction(templateId: string) {
  const { proposalId } = await cloneTemplateAction(templateId);
  redirect(`/itinerary/${proposalId}/customize`);
}
