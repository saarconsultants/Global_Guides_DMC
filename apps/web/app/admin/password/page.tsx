import { PageHeader } from '@/components/ui/page-header';
import { Card, CardContent } from '@/components/ui/card';
import { ChangePasswordForm } from '@/components/settings/change-password-form';
import { AdminPage } from '@/components/admin/admin-ui';
import { requireSuperAdmin } from '@/lib/auth/ctx';

export const dynamic = 'force-dynamic';

export default async function AdminPasswordPage() {
  const actor = await requireSuperAdmin();
  return (
    <AdminPage narrow>
      <PageHeader title="Change password" description={`For your sign-in, ${actor.email}. Your new password works straight away.`} />
      <Card className="max-w-md">
        <CardContent className="pt-6">
          <ChangePasswordForm />
        </CardContent>
      </Card>
    </AdminPage>
  );
}
