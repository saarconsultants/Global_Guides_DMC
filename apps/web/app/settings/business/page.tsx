import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/ui/page-header';
import { Card, CardContent } from '@/components/ui/card';
import { Input, Label } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { ActionForm } from '@/components/ui/action-form';
import { requireAgency } from '@/lib/auth/ctx';
import { can } from '@/lib/auth/permissions';
import { db } from '@/lib/db/client';
import { DEFAULT_TAX_NOTE } from '@/lib/tax';
import { saveBusinessSettingsAction } from '@/app/actions/branding';
import { SettingsTabs, SETTINGS_CONTAINER } from '@/components/settings/settings-tabs';
import { SettingsNotice } from '@/components/settings/settings-notice';
import { Building2, Percent, ScrollText } from 'lucide-react';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Business & tax · Settings' };

const TEXTAREA = 'w-full rounded-md border border-border bg-surface px-3.5 py-2.5 text-[15px] text-ink placeholder:text-[rgb(var(--text-tertiary))] hover:border-border-strong focus:border-crimson-700 focus:outline-none focus:ring-2 focus:ring-crimson-700/15 disabled:cursor-not-allowed disabled:bg-surface-2';
const HINT = 'text-xs text-[rgb(var(--text-secondary))] mt-1';

export default async function BusinessSettingsPage() {
  const actor = await requireAgency();
  if (!can(actor.role, 'settings.tax')) redirect('/settings/account');
  const a = await db.agency.findUnique({ where: { id: actor.agencyId } });
  if (!a) return null;
  const lookOnly = !!actor.impersonating;

  return (
    <div className={SETTINGS_CONTAINER}>
      <PageHeader
        title="Settings"
        description="Agency profile, white-label branding, markup, tax and team. These affect what your customers see on every share link."
        actions={<span className="text-xs text-[rgb(var(--text-secondary))]">Agency ID · <span className="font-mono">{a.code}</span></span>}
      />
      <SettingsTabs active="business" role={actor.role} />
      {lookOnly && <SettingsNotice lookOnly />}
      <div>
        <h2 className="text-[18px] font-extrabold text-ink tracking-[-0.01em]">Business &amp; tax</h2>
        <p className="text-[14px] text-[rgb(var(--text-secondary))] mt-1 max-w-2xl">Your registered details, tax rates and the terms printed on proposals and documents. Documents show only the fields you fill in.</p>
      </div>

      <ActionForm action={saveBusinessSettingsAction} success="Business settings saved" className="flex flex-col gap-5 max-w-4xl">
        <fieldset disabled={lookOnly} className="contents">
          <Card>
            <CardContent className="pt-6 space-y-4">
              <h3 className="text-lg font-semibold text-ink inline-flex items-center gap-2"><Building2 className="w-4 h-4 text-crimson-700" />Business details</h3>
              <div className="grid sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <Label htmlFor="legalName">Registered business name</Label>
                  <Input id="legalName" name="legalName" defaultValue={a.legalName ?? ''} maxLength={160} autoComplete="organization" placeholder="e.g. Wandermark Travels Private Limited" />
                </div>
                <div className="sm:col-span-2">
                  <Label htmlFor="address">Address</Label>
                  <textarea id="address" name="address" defaultValue={a.address ?? ''} maxLength={500} rows={3} autoComplete="street-address" className={TEXTAREA} />
                </div>
                <div>
                  <Label htmlFor="gstin">GSTIN</Label>
                  <Input id="gstin" name="gstin" defaultValue={a.gstin ?? ''} maxLength={15} autoCapitalize="characters" spellCheck={false} className="font-mono uppercase placeholder:normal-case" placeholder="15 characters" />
                </div>
                <div>
                  <Label htmlFor="pan">PAN</Label>
                  <Input id="pan" name="pan" defaultValue={a.pan ?? ''} maxLength={10} autoCapitalize="characters" spellCheck={false} className="font-mono uppercase placeholder:normal-case" placeholder="10 characters" />
                </div>
                <div>
                  <Label htmlFor="stateCode">GST state code</Label>
                  <Input id="stateCode" name="stateCode" defaultValue={a.stateCode ?? ''} maxLength={2} inputMode="numeric" className="font-mono" placeholder="e.g. 27" />
                  <p className={HINT}>Filled in from your GSTIN when left empty.</p>
                </div>
                <div>
                  <Label htmlFor="website">Website</Label>
                  <Input id="website" name="website" type="text" inputMode="url" autoCapitalize="none" spellCheck={false} defaultValue={a.website ?? ''} maxLength={200} placeholder="www.youragency.com" />
                </div>
                <div>
                  <Label htmlFor="emergencyPhone">24-hour emergency phone</Label>
                  <Input id="emergencyPhone" name="emergencyPhone" type="tel" defaultValue={a.emergencyPhone ?? ''} maxLength={30} />
                  <p className={HINT}>Printed on vouchers. When empty, vouchers use your support phone ({a.supportPhone ?? a.contact ?? 'not set'}, under Profile &amp; branding).</p>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-6 space-y-4">
              <h3 className="text-lg font-semibold text-ink inline-flex items-center gap-2"><Percent className="w-4 h-4 text-crimson-700" />Tax</h3>
              <p className="text-xs text-[rgb(var(--text-secondary))]">Enter the rates your accountant has confirmed. 0 means the line is off. GST and TCS lines and the tax invoice appear only when you have a GSTIN and a rate above 0. While both rates are 0, proposals say: &ldquo;{DEFAULT_TAX_NOTE}&rdquo;</p>
              <div className="grid sm:grid-cols-3 gap-4">
                <div>
                  <Label htmlFor="gstPct">GST rate (%)</Label>
                  <Input id="gstPct" name="gstPct" type="number" min={0} max={28} step={0.01} defaultValue={a.gstPct || ''} placeholder="0 (off)" />
                </div>
                <div>
                  <Label htmlFor="gstBasis">GST is charged on</Label>
                  <select id="gstBasis" name="gstBasis" defaultValue={a.gstBasis} className="control">
                    <option value="TOTAL">The whole package price</option>
                    <option value="MARKUP">Only my margin (markup)</option>
                  </select>
                </div>
                <div>
                  <Label htmlFor="tcsPct">TCS rate (%)</Label>
                  <Input id="tcsPct" name="tcsPct" type="number" min={0} max={20} step={0.01} defaultValue={a.tcsPct || ''} placeholder="0 (off)" />
                  <p className={HINT}>Applied only to trips outside India.</p>
                </div>
                <div>
                  <Label htmlFor="invoicePrefix">Invoice number prefix</Label>
                  <Input id="invoicePrefix" name="invoicePrefix" defaultValue={a.invoicePrefix ?? ''} maxLength={12} spellCheck={false} className="font-mono uppercase placeholder:normal-case" placeholder="e.g. WT/26-27/" />
                </div>
                <div className="sm:col-span-2 flex items-start gap-2.5 pt-1 sm:pt-7">
                  <input id="showTaxBreakdown" name="showTaxBreakdown" type="checkbox" defaultChecked={a.showTaxBreakdown} className="mt-0.5 h-5 w-5 rounded border-border accent-crimson-700" />
                  <label htmlFor="showTaxBreakdown" className="text-sm text-ink">Show GST and TCS as separate lines on the customer&apos;s proposal</label>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-6 space-y-4">
              <h3 className="text-lg font-semibold text-ink inline-flex items-center gap-2"><ScrollText className="w-4 h-4 text-crimson-700" />Documents</h3>
              <p className="text-xs text-[rgb(var(--text-secondary))]">Printed on proposals and PDFs in your words. Leave a box empty to leave that section out.</p>
              <div>
                <Label htmlFor="termsText">Terms and conditions</Label>
                <textarea id="termsText" name="termsText" defaultValue={a.termsText ?? ''} maxLength={5000} rows={5} className={TEXTAREA} />
              </div>
              <div>
                <Label htmlFor="cancellationText">Cancellation policy</Label>
                <textarea id="cancellationText" name="cancellationText" defaultValue={a.cancellationText ?? ''} maxLength={5000} rows={4} className={TEXTAREA} />
              </div>
              <div>
                <Label htmlFor="paymentTermsText">Payment terms</Label>
                <textarea id="paymentTermsText" name="paymentTermsText" defaultValue={a.paymentTermsText ?? ''} maxLength={5000} rows={3} className={TEXTAREA} />
              </div>
            </CardContent>
          </Card>

          {!lookOnly && (
            <div className="flex items-center justify-end">
              <Button type="submit">Save business settings</Button>
            </div>
          )}
        </fieldset>
      </ActionForm>
    </div>
  );
}
