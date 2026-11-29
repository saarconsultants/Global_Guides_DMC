import { PageHeader } from '@/components/ui/page-header';
import { Card, CardContent } from '@/components/ui/card';
import { Input, Label } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { ActionForm } from '@/components/ui/action-form';
import { SettingsTabs, SETTINGS_CONTAINER } from '@/components/settings/settings-tabs';
import { SettingsNotice } from '@/components/settings/settings-notice';
import { ChangePasswordForm } from '@/components/settings/change-password-form';
import { ChangeEmailForm } from '@/components/settings/change-email-form';
import { requireActor } from '@/lib/auth/ctx';
import { getSession } from '@/lib/auth/session';
import { CODE_LOGIN_GRACE_MS } from '@/lib/auth/signin';
import { db } from '@/lib/db/client';
import { updateProfileAction } from '@/app/actions/auth';
import { roleLabel } from '@/lib/labels';
import { AtSign, KeyRound, UserRound } from 'lucide-react';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'My account · Settings' };

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ newPassword?: string }> }) {
  const actor = await requireActor();
  const [user, s, sp] = await Promise.all([
    db.user.findUnique({ where: { id: actor.userId }, select: { name: true, email: true, emailNotifications: true } }),
    getSession(),
    searchParams,
  ]);
  if (!user) return null;
  // Signed in with an email code in the last 15 minutes: the new password doesn't need the old one.
  const recentCode = !!s.codeLoginAt && Date.now() - s.codeLoginAt < CODE_LOGIN_GRACE_MS;
  const lookOnly = !!actor.impersonating;

  return (
    <div className={SETTINGS_CONTAINER}>
      <PageHeader title="Settings" description={`Your own sign-in and profile, ${user.email}.`} />
      {actor.agencyId && <SettingsTabs active="account" role={actor.role} />}
      {lookOnly && <SettingsNotice>You are viewing as an agency. Changes here would apply to your own platform admin account, so stop viewing as the agency first.</SettingsNotice>}

      <div className="grid lg:grid-cols-2 gap-5 max-w-4xl items-start">
        <Card>
          <CardContent className="pt-6 space-y-4">
            <h2 className="text-lg font-semibold text-ink inline-flex items-center gap-2"><UserRound className="w-4 h-4 text-crimson-700" />Profile</h2>
            <ActionForm action={updateProfileAction} success="Profile saved" className="space-y-4">
              <fieldset disabled={lookOnly} className="space-y-4">
                <div>
                  <Label htmlFor="profile-name" required>Your name</Label>
                  <Input id="profile-name" name="name" defaultValue={user.name ?? ''} required maxLength={80} autoComplete="name" />
                  <p className="text-xs text-[rgb(var(--text-secondary))] mt-1">Shown to your team and on proposals you send.</p>
                </div>
                <div>
                  <Label htmlFor="profile-email">Sign-in email</Label>
                  <Input id="profile-email" value={user.email} readOnly disabled className="font-mono text-sm" />
                  <p className="text-xs text-[rgb(var(--text-secondary))] mt-1">Your role: {roleLabel(actor.role)}.</p>
                </div>
                <div className="flex items-start gap-2.5">
                  <input id="profile-notify" name="emailNotifications" type="checkbox" defaultChecked={user.emailNotifications} className="mt-0.5 h-5 w-5 rounded border-border accent-crimson-700" />
                  <label htmlFor="profile-notify" className="text-sm text-ink">
                    Email me about my work
                    <span className="block text-xs text-[rgb(var(--text-secondary))] mt-0.5">New enquiries, proposals opened, accepted or declined, bookings, wallet credits, leads assigned to you and follow-ups due. Sign-in codes and password emails always arrive.</span>
                  </label>
                </div>
                {!lookOnly && <div className="flex justify-end"><Button type="submit">Save profile</Button></div>}
              </fieldset>
            </ActionForm>
          </CardContent>
        </Card>

        <Card className={recentCode && sp.newPassword ? 'order-first' : undefined}>
          <CardContent className="pt-6 space-y-4">
            <h2 id="password" className="text-lg font-semibold text-ink inline-flex items-center gap-2"><KeyRound className="w-4 h-4 text-crimson-700" />{recentCode && sp.newPassword ? 'Choose a new password' : 'Change password'}</h2>
            {recentCode && <p role="status" className="text-sm text-[rgb(var(--text-secondary))]">You signed in with an email code, so you don&apos;t need your old password. This works for 15 minutes after signing in.</p>}
            {lookOnly ? null : <ChangePasswordForm needsCurrent={!recentCode} />}
            <p className="text-xs text-[rgb(var(--text-secondary))]">Changing your password signs you out on your other devices.</p>
          </CardContent>
        </Card>

        {!lookOnly && (
          <Card>
            <CardContent className="pt-6 space-y-4">
              <h2 className="text-lg font-semibold text-ink inline-flex items-center gap-2"><AtSign className="w-4 h-4 text-crimson-700" />Sign-in email</h2>
              <p className="text-sm text-[rgb(var(--text-secondary))]">We email a code to the new address to make sure it&apos;s yours. Your old address gets a note that it changed.</p>
              <ChangeEmailForm needsCurrent={!recentCode} />
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
