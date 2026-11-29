import Link from 'next/link';
import { db } from '@/lib/db/client';
import { notFound } from 'next/navigation';
import { AuthShell } from '@/components/auth/auth-shell';
import { InviteAcceptForm } from './invite-accept-form';
import { roleLabel } from '@/lib/labels';
import { inviteNeedsCode } from '@/lib/auth/signin';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Join your team' };

export default async function InviteAcceptPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invite = await db.invite.findUnique({ where: { token }, include: { agency: { select: { name: true, status: true } } } });
  if (!invite) notFound();

  const expired  = invite.expiresAt < new Date();
  const accepted = !!invite.acceptedAt;
  const suspended = invite.agency.status === 'SUSPENDED';
  const role = roleLabel(invite.role);
  const agency = invite.agency.name;

  const state = suspended
    ? { title: 'This invite can’t be used', subtitle: `${agency} isn’t active on Global Guides right now. Contact the agency for help.` }
    : expired
      ? { title: 'Invite expired', subtitle: `This invite link is more than 7 days old. Ask ${agency} to send you a fresh one.` }
      : accepted
        ? { title: 'Invite already accepted', subtitle: 'This invite has been used. Sign in with your email and password instead.' }
        : { title: 'Welcome to the team', subtitle: 'Add your name and a password to create your account.' };
  const open = !suspended && !expired && !accepted;

  return (
    <AuthShell
      panelTitle={`Join ${agency}`}
      panelBody={invite.role === 'AGENCY_OWNER' ? `You've been invited as the owner. You'll set up your agency and its team, and build and send trip proposals to customers.` : `You've been invited as ${role}. You'll build and send trip proposals with your team.`}
      title={state.title}
      subtitle={state.subtitle}
      footer={open ? undefined : <>Already have an account? <Link href="/login" className="text-crimson-700 hover:underline font-medium">Sign in</Link></>}
    >
      {open && <InviteAcceptForm token={token} email={invite.email} agencyName={agency} roleName={role} needsCode={inviteNeedsCode()} />}
    </AuthShell>
  );
}
