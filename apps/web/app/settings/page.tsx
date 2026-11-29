import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/ui/page-header';
import { requireAgency } from '@/lib/auth/ctx';
import { can } from '@/lib/auth/permissions';
import { db } from '@/lib/db/client';
import { BrandingForm } from '@/components/settings/branding-form';
import { SettingsTabs, SETTINGS_CONTAINER } from '@/components/settings/settings-tabs';
import { SettingsNotice } from '@/components/settings/settings-notice';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Profile & branding · Settings' };

export default async function SettingsPage() {
  const actor = await requireAgency();
  // Staff who can't change agency settings land on their own account page.
  if (!can(actor.role, 'settings.branding')) redirect('/settings/account');
  const agency = await db.agency.findUnique({ where: { id: actor.agencyId } });
  if (!agency) return null;

  return (
    <div className={SETTINGS_CONTAINER}>
      <PageHeader
        title="Settings"
        description="Agency profile, white-label branding, markup, tax and team. These affect what your customers see on every share link."
        actions={<span className="text-xs text-[rgb(var(--text-secondary))]">Agency ID · <span className="font-mono">{agency.code}</span></span>}
      />
      <SettingsTabs active="profile" role={actor.role} />
      {actor.impersonating && <SettingsNotice lookOnly />}
      <BrandingForm
        readOnly={!!actor.impersonating}
        initial={{
          name: agency.name, tagline: agency.tagline, logoUrl: agency.logoUrl,
          primaryColor: agency.primaryColor, accentColor: agency.accentColor,
          footerText: agency.footerText, supportEmail: agency.supportEmail ?? agency.email,
          supportPhone: agency.supportPhone ?? agency.contact,
        }}
      />
    </div>
  );
}
