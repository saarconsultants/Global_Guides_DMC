// Admin › Contracts › one contract › Edit rates.
import { notFound } from 'next/navigation';
import { AdminPage } from '@/components/admin/admin-ui';
import { ContractEditor } from '@/components/admin/contract-editor';
import { db } from '@/lib/db/client';
import { requireSuperAdmin } from '@/lib/auth/ctx';
import { contractSchema } from '@/lib/contracts/schema';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Edit contract' };

export default async function EditContractPage({ params }: { params: Promise<{ id: string }> }) {
  await requireSuperAdmin();
  const { id } = await params;
  const row = await db.rateContract.findUnique({ where: { id }, select: { id: true, status: true, data: true } });
  if (!row) notFound();
  return (
    <AdminPage>
      <ContractEditor id={row.id} status={row.status} initial={contractSchema.parse(JSON.parse(row.data))} />
    </AdminPage>
  );
}
