import { PageHeader } from '@/components/ui/page-header';
import { Card, CardContent } from '@/components/ui/card';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { AdminPage } from '@/components/admin/admin-ui';
import { CopyLink } from '@/components/admin/copy-link';
import { NewAgencyForm } from '@/components/admin/new-agency-form';
import { requireSuperAdmin } from '@/lib/auth/ctx';
import { appUrl } from '@/lib/flags';

export const metadata = { title: 'Onboard an agency' };

export default async function NewAgencyPage() {
  await requireSuperAdmin();
  return (
    <AdminPage narrow>
      <Link href="/admin/agencies" className="inline-flex items-center gap-1.5 min-h-8 text-sm text-[rgb(var(--text-secondary))] hover:text-crimson-700"><ArrowLeft className="w-4 h-4" /> Back to agencies</Link>
      <PageHeader
        title="Onboard an agency"
        description="Set up an agency yourself, for example after speaking to them offline. Or send them the signup link below."
      />
      <Card>
        <CardContent className="pt-6">
          <NewAgencyForm />
        </CardContent>
      </Card>

      <Card>
        <CardContent className="pt-6">
          <h2 className="text-[17px] font-bold text-ink tracking-[-0.01em]">Or share the signup link</h2>
          <p className="text-[13.5px] text-[rgb(var(--text-secondary))] mt-1 mb-4">The owner sets up their own account, brand and password.</p>
          <CopyLink value={`${appUrl()}/signup`} label="Public signup link" />
        </CardContent>
      </Card>
    </AdminPage>
  );
}
