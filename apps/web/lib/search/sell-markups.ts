// Server-only: the markups the search screens use for their "Customer price" view.
// Same rule as the hotel compare link: the product override from Settings → Sales, else the
// agency default. Destination and season rules are not applied here, so the screen calls it an estimate.

import { db } from '@/lib/db/client';
import { getActor } from '@/lib/auth/ctx';
import { can } from '@/lib/auth/permissions';
import { sellMarkups, type SearchProduct } from './price-math';

export interface SearchPriceView { markups: Record<SearchProduct, number>; canSeeNet: boolean }

export async function searchPriceView(): Promise<SearchPriceView> {
  const actor = await getActor();
  const agency = actor?.agencyId
    ? await db.agency.findUnique({ where: { id: actor.agencyId }, select: { markupPct: true, markupConfigJson: true } })
    : null;
  return {
    markups: sellMarkups(agency?.markupPct, agency?.markupConfigJson),
    // A counsellor never sees net cost: their search screens always show the customer price.
    canSeeNet: can(actor?.role, 'cost.view'),
  };
}
