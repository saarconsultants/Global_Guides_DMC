'use server';
import { proposalToItinerary } from '@/lib/db/proposals';
import { db } from '@/lib/db/client';
import { getActor } from '@/lib/auth/ctx';
import { can, proposalScope } from '@/lib/auth/permissions';
import { itineraryNetPaise } from '@/lib/itinerary/price';
import { scaleItinerary } from '@/lib/itinerary/sell-view';
import { counsellorSellPcts } from '@/lib/search/sell-markups';
import type { Itinerary } from '@/lib/itinerary/types';

export async function loadItineraryByIdAction(id: string): Promise<{ ok: true; itinerary: Itinerary } | { ok: false; error: string }> {
  // Signed out (or no agency): answer instead of letting getProposal redirect inside a client call.
  const actor = await getActor();
  if (!actor?.agencyId) return { ok: false, error: 'not_found' };
  // Treat the id as either a proposal id OR a fresh in-memory id (it_xxx) — only proposal ids resolve.
  // Counsellors open only their own or assigned proposals (same scope as the Proposals list).
  const p = await db.proposal.findFirst({ where: { id: String(id), agencyId: actor.agencyId, ...proposalScope(actor) }, include: { lead: true } });
  if (!p) return { ok: false, error: 'not_found' };
  const itin = proposalToItinerary(p);
  if (!itin) return { ok: false, error: 'not_found' };
  // The builder works in net prices and adds the markup at save. Handing it the customer
  // price would apply the markup a second time. The net is re-added from the trip's own lines
  // (the same sum the builder shows), so a row saved with a wrong net is corrected on the next save.
  const net = itineraryNetPaise(itin) || Number(p.netCostPaise) || Number(p.pricePaise);
  const adults = itin.intake.rooms.reduce((s, r) => s + r.adults, 0) || 1;
  // A counsellor gets every line at the customer level instead (net cost never leaves the server for them).
  const pcts = await counsellorSellPcts(actor);
  const view = pcts ? scaleItinerary(itin, pcts, 'up') : { ...itin, pricePaise: net, pricePerAdultPaise: Math.round(net / adults) };
  return {
    ok: true,
    itinerary: {
      ...view,
      proposal: {
        id: p.id, code: p.code, status: p.status,
        customerName: p.lead?.customerName ?? undefined, customerEmail: p.lead?.customerEmail ?? undefined, customerPhone: p.lead?.customerPhone ?? undefined,
        // Margin is hidden from roles without cost.view (their saves use the agency's rules).
        markupPct: net > 0 && can(actor.role, 'cost.view') ? Math.round((Number(p.markupPaise) / net) * 1000) / 10 : 0,
      },
    },
  };
}
