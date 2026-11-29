import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getActor } from '@/lib/auth/ctx';

// Already signed in? Skip the sign-in and sign-up forms. getActor (not the raw cookie) decides, so a
// stale cookie from a removed user or suspended agency still sees the form instead of a redirect loop.
export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  // Not while a sign-in action is re-rendering this page: the form itself sends the user on (to ?next=,
  // or to the new-password page after "Forgot?"), and a redirect here would race it.
  if (!(await headers()).get('next-action')) {
    const actor = await getActor();
    if (actor) redirect(actor.role === 'SUPER_ADMIN' ? '/admin' : '/dashboard');
  }
  return children;
}
