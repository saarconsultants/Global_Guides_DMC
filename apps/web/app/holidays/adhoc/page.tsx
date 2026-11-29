import { PageHeader } from '@/components/ui/page-header';
import { Card, CardContent } from '@/components/ui/card';
import Link from 'next/link';
import { requireAgency } from '@/lib/auth/ctx';
import { AdhocGroupForm } from './adhoc-form';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Group quote request' };

export default async function AdhocGroupPage() {
  await requireAgency();
  return (
    <div className="mx-auto max-w-3xl px-6 py-10 space-y-6">
      <div className="flex items-center gap-2 text-sm">
        <Link href="/holidays" className="hit-area text-[rgb(var(--text-secondary))] hover:text-ink">Holidays</Link>
        <span className="text-[rgb(var(--text-tertiary))]">›</span>
        <span className="text-ink font-medium">Ad-hoc group</span>
      </div>
      <PageHeader
        eyebrow="Ad-hoc group"
        title="Custom group quote (15+ pax)"
        description="Tell us the destination, dates and rough group size, and we'll get back to you."
      />

      <Card>
        <CardContent className="pt-6">
          <AdhocGroupForm />
        </CardContent>
      </Card>
    </div>
  );
}
