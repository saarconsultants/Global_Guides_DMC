import { redirect } from 'next/navigation';

// Change password now lives on My account (/settings/account), with the profile.
export default function ChangePasswordPage() {
  redirect('/settings/account#password');
}
