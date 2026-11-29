import { redirect } from 'next/navigation';

// Signing out is a POST through logoutAction (app/actions/auth.ts), which Next checks comes from this
// site, so a link on another website can't sign an agent out. Old links and bookmarks just go home.
export function GET() {
  redirect('/');
}
