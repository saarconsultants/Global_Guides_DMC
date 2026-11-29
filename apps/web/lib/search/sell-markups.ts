// Server-only: the markups the search screens use for their "Customer price" view.
// Same rule as the hotel compare link: the product override from Settings → Sales, else the
// agency default. Destination and season rules are not applied here, so the screen calls it an estimate.

import { db } from '@/lib/db/client';
import { getActor, type ActorContext } from '@/lib/auth/ctx';
import { can } from '@/lib/auth/permissions';
import { parseProductMarkup } from '@/lib/markup';
import { sellPcts, type SellPcts } from '@/lib/itinerary/sell-view';
import { sellMarkups, type SearchProduct } from './price-math';

export interface SearchPriceView { markups: Record<SearchProduct, number>; canSeeNet: boolean }

export async function searchPriceView(): Promise<SearchPriceView> {
  const actor = await getActor();
  // A counsellor never sees net cost: the server already sends them customer prices (counsellorSellPcts),
  // so their screens add nothing and never receive the markup %.
  if (!can(actor?.role, 'cost.view')) return { markups: { HOTEL: 0, FLIGHT: 0, ACTIVITY: 0, TRANSFER: 0 }, canSeeNet: false };
  const agency = actor?.agencyId
    ? await db.agency.findUnique({ where: { id: actor.agencyId }, select: { markupPct: true, markupConfigJson: true } })
    : null;
  return { markups: sellMarkups(agency?.markupPct, agency?.markupConfigJson), canSeeNet: true };
}

/**
 * Null when this user may see net cost. Otherwise the % each product's prices must carry before they
 * leave the server (lib/itinerary/sell-view), and come off again when their trip is saved.
 * Pass the actor when the caller already has it.
 */
export async function counsellorSellPcts(actor?: Pick<ActorContext, 'role' | 'agencyId'> | null): Promise<SellPcts | null> {
  const a = actor === undefined ? await getActor() : actor;
  if (!a?.agencyId || can(a.role, 'cost.view')) return null;
  return agencySellPcts(a.agencyId);
}

/** The % each product's lines carry in a customer-level (counsellor) view of this agency's trips. */
export async function agencySellPcts(agencyId: string): Promise<SellPcts> {
  const agency = await db.agency.findUnique({ where: { id: agencyId }, select: { markupPct: true, markupConfigJson: true } });
  return sellPcts({ defaultPct: agency?.markupPct ?? 15, productPct: parseProductMarkup(agency?.markupConfigJson) });
}
