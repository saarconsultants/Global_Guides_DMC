import { db } from '@/lib/db/client';
import { requireSuperAdmin } from '@/lib/auth/ctx';
import { notFound } from 'next/navigation';
import { PageHeader } from '@/components/ui/page-header';
import { TemplateForm } from '@/components/admin/template-form';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { AdminPage } from '@/components/admin/admin-ui';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Edit template' };

export default async function EditTemplatePage({ params }: { params: Promise<{ id: string }> }) {
  await requireSuperAdmin();
  const { id } = await params;
  const t = await db.itineraryTemplate.findUnique({ where: { id } });
  if (!t) notFound();
  return (
    <AdminPage>
      <Link href="/admin/templates" className="inline-flex items-center gap-1.5 min-h-8 text-sm text-[rgb(var(--text-secondary))] hover:text-crimson-700"><ArrowLeft className="w-4 h-4" /> Back to templates</Link>
      <PageHeader title={t.title} description="Edit and re-publish. Changes apply to every agency's Suggested page immediately." />
      <TemplateForm initial={{
        id: t.id,
        code: t.code,
        title: t.title,
        hero: t.hero,
        region: t.region,
        category: t.category,
        totalNights: t.totalNights,
        startingPriceRupees: Math.round(Number(t.startingPricePaise) / 100),
        blurb: t.blurb,
        destinations: t.destinations,
        priceNote: t.priceNote,
        published: t.published,
      }} />
    </AdminPage>
  );
}
