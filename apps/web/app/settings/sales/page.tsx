import { PageHeader } from '@/components/ui/page-header';
import { Card, CardContent } from '@/components/ui/card';
import { Input, Label } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { redirect } from 'next/navigation';
import { requireAgency } from '@/lib/auth/ctx';
import { can } from '@/lib/auth/permissions';
import { db } from '@/lib/db/client';
import { saveSalesSettingsAction } from '@/app/actions/branding';
import { Percent, Plane, Hotel as HotelIcon, Car, MapPin, FileText, Clock } from 'lucide-react';
import { SettingsTabs, SETTINGS_CONTAINER } from '@/components/settings/settings-tabs';
import { MarginCalculator } from '@/components/settings/margin-calculator';
import { MarkupRulesEditor } from '@/components/settings/markup-rules-editor';
import { parseMarkupRules, parseProductOverrides } from '@/lib/markup';
import { SUPPORTED_CURRENCIES } from '@/lib/money';
import { CalendarRange, Globe } from 'lucide-react';
import { ActionForm } from '@/components/ui/action-form';
import { SettingsNotice } from '@/components/settings/settings-notice';
import { flightsEnabled } from '@/lib/flags';

export const dynamic = 'force-dynamic';

const PRODUCT_META = [
  { key: 'HOTEL',     label: 'Hotels',     icon: HotelIcon },
  { key: 'TRANSFER',  label: 'Transfers',  icon: Car },
  { key: 'ACTIVITY',  label: 'Activities', icon: MapPin },
  { key: 'FLIGHT',    label: 'Flights',    icon: Plane },
  { key: 'VISA',      label: 'Visa',       icon: FileText },
] as const;

export const metadata = { title: 'Sales & markup · Settings' };

export default async function SalesSettingsPage() {
  const actor = await requireAgency();
  if (!can(actor.role, 'settings.markup')) redirect('/settings/account');
  const agency = await db.agency.findUnique({ where: { id: actor.agencyId } });
  const flightsOn = flightsEnabled();
  if (!agency) return null;
  const overrides: Record<string, number> = parseProductOverrides(agency.markupConfigJson);
  const lookOnly = !!actor.impersonating;
  const markupRules = parseMarkupRules(agency.markupRulesJson);

  return (
    <div className={SETTINGS_CONTAINER}>
      <PageHeader
        title="Settings"
        description="Agency profile, white-label branding, markup, tax and team. These affect what your customers see on every share link."
        actions={<span className="text-xs text-[rgb(var(--text-secondary))]">Agency ID · <span className="font-mono">{agency.code}</span></span>}
      />
      <SettingsTabs active="sales" role={actor.role} />
      {lookOnly && <SettingsNotice lookOnly />}
      <div>
        <h2 className="text-[18px] font-extrabold text-ink tracking-[-0.01em]">Sales &amp; markup</h2>
        <p className="text-[14px] text-[rgb(var(--text-secondary))] mt-1 max-w-2xl">Set how much you add over net cost. A destination or season rule sets the markup for the whole trip; otherwise each product uses its own markup, or the default.</p>
      </div>

      <ActionForm action={saveSalesSettingsAction} success="Sales settings saved" guardUnsaved className="flex flex-col gap-5 max-w-4xl">
        <fieldset disabled={lookOnly} className="contents">
        <Card>
          <CardContent className="pt-6 space-y-4">
            <h2 className="text-lg font-semibold text-ink inline-flex items-center gap-2"><Globe className="w-4 h-4 text-crimson-700" />Display currency</h2>
            <p className="text-xs text-[rgb(var(--text-secondary))]">Quote your customers in this currency. Live exchange rates convert supplier costs automatically — your internal books stay in INR.</p>
            <div className="max-w-xs">
              <select name="currency" aria-label="Display currency" defaultValue={agency.currency ?? 'INR'} className="control">
                {SUPPORTED_CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>{c.code} · {c.name} ({c.symbol})</option>
                ))}
              </select>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-6 space-y-4">
            <h2 className="text-lg font-semibold text-ink inline-flex items-center gap-2"><Percent className="w-4 h-4 text-crimson-700" />Default markup</h2>
            <p className="text-xs text-[rgb(var(--text-secondary))]">Applied across all products unless an override below kicks in.</p>
            <div className="flex items-center gap-3 max-w-xs">
              <Input name="markupPct" aria-label="Default markup percent" type="number" defaultValue={agency.markupPct} step="any" min={0} max={100} required />
              <span className="text-sm text-[rgb(var(--text-secondary))]">%</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-6 space-y-4">
            <div>
              <h2 className="text-lg font-semibold text-ink">Per-product overrides</h2>
              <p className="text-xs text-[rgb(var(--text-secondary))]">Leave a field empty to use the default markup ({agency.markupPct}%) for that product. Values are %.</p>
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              {/* Flights off: keep any saved flight markup without offering the field. */}
              {!flightsOn && <input type="hidden" name="markup_FLIGHT" value={overrides.FLIGHT ?? ''} />}
              {PRODUCT_META.filter((p) => flightsOn || p.key !== 'FLIGHT').map(({ key, label, icon: Icon }) => (
                <div key={key}>
                  <Label>
                    <span className="inline-flex items-center gap-1.5"><Icon className="w-3.5 h-3.5 text-crimson-700" />{label}</span>
                  </Label>
                  <div className="flex items-center gap-2">
                    <Input name={`markup_${key}`} type="number" step="any" min={0} max={100} defaultValue={overrides[key] ?? ''} placeholder={`Default (${agency.markupPct}%)`} aria-label={`${label} markup percent`} />
                    <span className="text-sm text-[rgb(var(--text-secondary))]">%</span>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-6 space-y-4">
            <div>
              <h2 className="text-lg font-semibold text-ink inline-flex items-center gap-2"><CalendarRange className="w-4 h-4 text-crimson-700" />Destination &amp; season rules</h2>
              <p className="text-xs text-[rgb(var(--text-secondary))]">Charge more (or less) for specific destinations or travel dates. The most specific matching rule wins; otherwise the default markup applies. Used automatically when you save a proposal.</p>
            </div>
            <MarkupRulesEditor initial={markupRules} defaultPct={agency.markupPct} />
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-6 space-y-4">
            <h2 className="text-lg font-semibold text-ink inline-flex items-center gap-2"><Clock className="w-4 h-4 text-crimson-700" />Quotes and visa</h2>
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <Label htmlFor="quote-validity" required>Quote valid for (days)</Label>
                <Input id="quote-validity" name="quoteValidityDays" type="number" min={1} max={90} step={1} defaultValue={agency.quoteValidityDays} required />
                <p className="text-xs text-[rgb(var(--text-secondary))] mt-1">After this, the customer page says the quote has expired and can&apos;t be accepted.</p>
              </div>
              <div>
                <Label htmlFor="visa-fee">Visa fee per traveller (₹)</Label>
                <Input id="visa-fee" name="visaFeeRupees" type="number" min={0} max={100000} step={1} defaultValue={agency.visaFeePaise > 0n ? String(agency.visaFeePaise / 100n) : ''} placeholder="0 (visa information only)" />
                <p className="text-xs text-[rgb(var(--text-secondary))] mt-1">Leave empty or 0 to show visa information without a price. Otherwise this is charged per traveller for each visa added to a trip.</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <MarginCalculator defaultMarkupPct={agency.markupPct} overrides={overrides} flightsOn={flightsOn} />

        <Card>
          <CardContent className="pt-6 text-xs text-[rgb(var(--text-secondary))]">
            <strong className="text-ink block mb-1">How this works</strong>
            <p>When you save a proposal, each product (hotels, transfers, activities, {flightsOn ? 'flights, ' : ''}visa) is priced at supplier net cost plus the markup % that applies to it: a matching destination or season rule first, then the product&apos;s own markup, then the default. A markup you type in the Save dialog replaces these for that proposal. The customer sees only the marked-up total. Your wallet is debited at net cost when the booking is confirmed.</p>
          </CardContent>
        </Card>

        {!lookOnly && (
          <div className="flex items-center justify-end gap-2">
            <Button type="submit">Save sales settings</Button>
          </div>
        )}
        </fieldset>
      </ActionForm>
    </div>
  );
}
