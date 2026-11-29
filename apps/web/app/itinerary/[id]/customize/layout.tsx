import { requireAgency } from '@/lib/auth/ctx';
import { can } from '@/lib/auth/permissions';
import { flightsEnabled } from '@/lib/flags';
import { db } from '@/lib/db/client';
import { parseMarkupRules, parseProductMarkup } from '@/lib/markup';
import { BuilderSettingsProvider } from '@/components/itinerary/builder-context';

// Page title only: the page itself is a client component and cannot export metadata.
export const metadata = { title: 'Trip builder' };
// Server actions run here too: saving re-prices, and emailing renders the proposal PDF.
export const maxDuration = 30;

// The builder page is a client component; this passes it the agency's role, flags and pricing rules.
export default async function CustomizeLayout({ children }: { children: React.ReactNode }) {
  const actor = await requireAgency();
  const agency = await db.agency.findUnique({
    where: { id: actor.agencyId },
    select: { markupPct: true, markupConfigJson: true, markupRulesJson: true, visaFeePaise: true },
  });
  return (
    <BuilderSettingsProvider value={{
      canViewCost: can(actor.role, 'cost.view'),
      flightsOn: flightsEnabled(),
      visaFeePaise: Number(agency?.visaFeePaise ?? 0),
      markup: { defaultPct: agency?.markupPct ?? 15, productPct: parseProductMarkup(agency?.markupConfigJson), rules: parseMarkupRules(agency?.markupRulesJson) },
    }}>
      {children}
    </BuilderSettingsProvider>
  );
}
