import { db } from '@/lib/db/client';
import { Card, CardContent } from '@/components/ui/card';
import { Pill } from '@/components/ui/pill';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState } from '@/components/ui/empty-state';
import { requireAgency } from '@/lib/auth/ctx';
import { can, denyReason } from '@/lib/auth/permissions';
import { createInviteAction, revokeInviteAction, removeTeamMemberAction, changeMemberRoleAction } from '@/app/actions/team';
import { formatDateShort } from '@/lib/utils';
import { MailPlus } from 'lucide-react';
import { SettingsTabs, SETTINGS_CONTAINER } from '@/components/settings/settings-tabs';
import { roleLabel } from '@/lib/labels';
import { InviteLinkCopyButton } from '@/components/settings/invite-link-copy';
import { ActionForm } from '@/components/ui/action-form';
import { ResetPasswordButton } from '@/components/settings/reset-password-button';
import { TeamPerformance } from '@/components/settings/team-performance';
import { SettingsNotice } from '@/components/settings/settings-notice';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Team · Settings' };

export default async function TeamSettingsPage({ searchParams }: { searchParams: Promise<{ d?: string }> }) {
  const actor = await requireAgency();
  // seesInvites: invite links are a way in, so only people who manage the team ever receive them.
  const seesInvites = can(actor.role, 'team.manage');
  const isOwner = !denyReason(actor, 'team.manage');   // false while a platform admin views as the agency (look-only)
  // Counsellors see only their own performance here, never colleagues' emails, roles or logins (DECISIONS role matrix).
  const seesTeam = can(actor.role, 'performance.viewAll');
  const now = new Date();
  const [agency, users, invites, sp] = await Promise.all([
    db.agency.findUnique({ where: { id: actor.agencyId }, select: { code: true } }),
    seesTeam ? db.user.findMany({ where: { agencyId: actor.agencyId }, orderBy: { createdAt: 'asc' }, select: { id: true, email: true, name: true, role: true, lastLoginAt: true, createdAt: true } }) : Promise.resolve([]),
    seesInvites ? db.invite.findMany({ where: { agencyId: actor.agencyId, acceptedAt: null }, orderBy: { createdAt: 'desc' } }) : Promise.resolve([]),
    searchParams,
  ]);

  return (
    <div className={SETTINGS_CONTAINER}>
      <PageHeader
        title="Settings"
        description={seesInvites ? 'Agency profile, white-label branding, markup, tax and team. These affect what your customers see on every share link.' : seesTeam ? 'Your team and your own account.' : 'Your performance and your own account.'}
        actions={<span className="text-xs text-[rgb(var(--text-secondary))]">Agency ID · <span className="font-mono">{agency?.code ?? "—"}</span></span>}
      />
      <SettingsTabs active="team" role={actor.role} />
      {seesTeam && <div>
        <h2 className="text-[18px] font-extrabold text-ink tracking-[-0.01em]">Team</h2>
        <p className="text-[14px] text-[rgb(var(--text-secondary))] mt-1 max-w-2xl">{seesInvites ? 'Invite counsellors and ops staff. We email each person a private link; they confirm their email with a code before joining.' : 'Who is on your agency team.'}</p>
      </div>}

      {actor.impersonating ? <SettingsNotice lookOnly /> : !isOwner && seesTeam && <SettingsNotice>Only the agency owner can manage the team. You can still see who&apos;s on the team.</SettingsNotice>}

      {isOwner && (
        <Card>
          <CardContent className="pt-6 space-y-3">
            <h3 className="text-[16px] font-extrabold text-ink inline-flex items-center gap-2"><MailPlus className="w-4 h-4 text-crimson-700" />Invite a team member</h3>
            <ActionForm action={createInviteAction} success="Invite created" resetOnSuccess className="grid sm:grid-cols-[1fr_180px_140px] gap-2">
              <div><Label htmlFor="invite-email">Email</Label><Input id="invite-email" name="email" type="email" required placeholder="counsellor@youragency.com" /></div>
              <div><Label htmlFor="invite-role">Role</Label>
                <select id="invite-role" name="role" defaultValue="COUNSELLOR" className="control">
                  <option value="COUNSELLOR">Counsellor</option>
                  <option value="OPS">Ops</option>
                  <option value="AGENCY_OWNER">Co-owner</option>
                </select>
              </div>
              <div className="flex items-end"><Button type="submit" className="w-full">Send invite</Button></div>
            </ActionForm>
            <ul className="text-xs text-[rgb(var(--text-secondary))] space-y-1">
              <li><strong className="text-ink">Counsellor:</strong> builds, saves and sends trips; sees only their own leads and proposals; can&apos;t book, see the wallet or net cost.</li>
              <li><strong className="text-ink">Ops:</strong> everything a counsellor does for all leads, plus booking, cancelling and the wallet statement.</li>
              <li><strong className="text-ink">Co-owner:</strong> everything, including settings, team and wallet top-up.</li>
            </ul>
            <p className="text-xs text-[rgb(var(--text-secondary))]">We email the invite link. It works for 7 days, and only for the invited email address. You can also copy it from Pending invites and send it on WhatsApp.</p>
          </CardContent>
        </Card>
      )}

      {seesInvites && (
      <section>
        <h3 className="text-[16px] font-extrabold text-ink mb-3">Pending invites ({invites.length})</h3>
        <Card><CardContent className="pt-2">
          {invites.length === 0 ? (
            <EmptyState dense icon={<MailPlus className="w-7 h-7" />} title="No pending invites" body="When you invite a teammate, the invite shows here until they join." />
          ) : (
            <>
            <ul className="md:hidden divide-y divide-border-subtle">
              {invites.map((inv) => (
                <li key={inv.id} className="py-3.5 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <span className="font-medium text-ink break-all">{inv.email}</span>
                    <Pill variant="neutral">{roleLabel(inv.role)}</Pill>
                  </div>
                  <div className="text-[12.5px] text-[rgb(var(--text-secondary))]">{inv.expiresAt < now ? <span className="font-semibold text-danger-500">Expired: invite them again</span> : <>Expires <span className="font-mono">{formatDateShort(inv.expiresAt)}</span></>}</div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    {inv.expiresAt >= now && <InviteLinkCopyButton path={`/invite/${inv.token}`} />}
                    {isOwner && (
                      <ActionForm action={revokeInviteAction.bind(null, inv.id)} confirm="Revoke this invite?" success="Invite revoked" className="inline">
                        <button className="inline-flex items-center min-h-6 hit-area text-danger-500 hover:underline text-xs font-medium">Revoke</button>
                      </ActionForm>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-left label border-b border-border"><th className="py-3 pr-4">Email</th><th className="py-3 pr-4">Role</th><th className="py-3 pr-4">Expires</th><th className="py-3 pr-4">Invite link</th><th className="py-3"><span className="sr-only">Actions</span></th></tr></thead>
                <tbody>
                  {invites.map((inv) => (
                    <tr key={inv.id} className="border-b border-border-subtle hover:bg-surface-2 transition-colors">
                      <td className="py-3 pr-4 font-medium">{inv.email}</td>
                      <td className="py-3 pr-4"><Pill variant="neutral">{roleLabel(inv.role)}</Pill></td>
                      <td className="py-3 pr-4 text-[rgb(var(--text-secondary))] text-xs font-mono whitespace-nowrap">{inv.expiresAt < now ? <span className="font-sans font-semibold text-danger-500">Expired</span> : formatDateShort(inv.expiresAt)}</td>
                      <td className="py-3 pr-4">
                        {inv.expiresAt < now ? <span className="text-xs text-[rgb(var(--text-secondary))]">Invite them again</span> : <InviteLinkCopyButton path={`/invite/${inv.token}`} />}
                      </td>
                      <td className="py-3 text-right">
                        {isOwner && (
                          <ActionForm action={revokeInviteAction.bind(null, inv.id)} confirm="Revoke this invite?" success="Invite revoked" className="inline">
                            <button className="inline-flex items-center min-h-6 hit-area text-danger-500 hover:underline text-xs font-medium">Revoke</button>
                          </ActionForm>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>
          )}
        </CardContent></Card>
      </section>
      )}

      {seesTeam && <section>
        <h3 className="text-[16px] font-extrabold text-ink mb-3">Members ({users.length})</h3>
        <Card><CardContent className="pt-2">
          {/* Phones: one card per member. */}
          <ul className="md:hidden divide-y divide-border-subtle">
            {users.map((u) => (
              <li key={u.id} className="py-3.5 space-y-1.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-bold text-ink break-words">{u.name ?? u.email}{u.id === actor.userId && <span className="ml-1.5 text-[12px] font-semibold text-[rgb(var(--text-secondary))]">(you)</span>}</div>
                    {u.name && <div className="text-[12.5px] text-[rgb(var(--text-secondary))] break-all">{u.email}</div>}
                  </div>
                  <Pill variant="neutral">{roleLabel(u.role)}</Pill>
                </div>
                <div className="text-[12.5px] text-[rgb(var(--text-secondary))]">Last login <span className="font-mono">{u.lastLoginAt ? formatDateShort(u.lastLoginAt) : 'never'}</span> · Joined <span className="font-mono">{formatDateShort(u.createdAt)}</span></div>
                <MemberActions u={u} isOwner={isOwner} selfId={actor.userId} />
              </li>
            ))}
          </ul>
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left label border-b border-border"><th className="py-3 pr-4">Email</th><th className="py-3 pr-4">Name</th><th className="py-3 pr-4">Role</th><th className="py-3 pr-4">Last login</th><th className="py-3 pr-4">Joined</th><th className="py-3"><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id} className="border-b border-border-subtle hover:bg-surface-2 transition-colors">
                    <td className="py-3 pr-4">{u.email}{u.id === actor.userId && <span className="ml-1.5 text-[12px] font-semibold text-[rgb(var(--text-secondary))]">(you)</span>}</td>
                    <td className="py-3 pr-4">{u.name ?? '—'}</td>
                    <td className="py-3 pr-4"><Pill variant="neutral">{roleLabel(u.role)}</Pill></td>
                    <td className="py-3 pr-4 text-[rgb(var(--text-secondary))] text-xs font-mono whitespace-nowrap">{u.lastLoginAt ? formatDateShort(u.lastLoginAt) : 'never'}</td>
                    <td className="py-3 pr-4 text-[rgb(var(--text-secondary))] text-xs font-mono whitespace-nowrap">{formatDateShort(u.createdAt)}</td>
                    <td className="py-3 text-right"><MemberActions u={u} isOwner={isOwner} selfId={actor.userId} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent></Card>
      </section>}

      <TeamPerformance agencyId={actor.agencyId} viewerId={actor.userId} all={can(actor.role, 'performance.viewAll')} windowKey={sp.d} />
    </div>
  );
}

function MemberActions({ u, isOwner, selfId }: { u: { id: string; email: string; role: string }; isOwner: boolean; selfId: string }) {
  if (!isOwner || u.id === selfId) return null;
  return (
    <div className="inline-flex flex-wrap items-center gap-x-4 gap-y-1">
      {u.role !== 'SUPER_ADMIN' && (
        <ActionForm action={changeMemberRoleAction.bind(null, u.id)} success="Role changed" className="inline-flex items-center gap-1.5">
          <select name="role" defaultValue={u.role} aria-label={`Role for ${u.email}`} className="control h-8 w-auto py-0 text-xs">
            <option value="COUNSELLOR">Counsellor</option>
            <option value="OPS">Ops</option>
            <option value="AGENCY_OWNER">Co-owner</option>
          </select>
          <button type="submit" className="inline-flex items-center min-h-6 hit-area whitespace-nowrap text-crimson-700 hover:underline text-xs font-medium">Change role</button>
        </ActionForm>
      )}
      {u.role !== 'SUPER_ADMIN' && <ResetPasswordButton userId={u.id} email={u.email} />}
      <ActionForm action={removeTeamMemberAction.bind(null, u.id)} confirm="Remove this team member? They lose access immediately." success="Member removed" className="inline">
        <button className="inline-flex items-center min-h-6 hit-area text-danger-500 hover:underline text-xs font-medium">Remove</button>
      </ActionForm>
    </div>
  );
}
