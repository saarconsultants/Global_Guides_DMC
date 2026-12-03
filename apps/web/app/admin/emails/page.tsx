import type { Metadata } from 'next';
import { Mail } from 'lucide-react';
import { db } from '@/lib/db/client';
import { requireSuperAdmin } from '@/lib/auth/ctx';
import { PageHeader } from '@/components/ui/page-header';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Pill } from '@/components/ui/pill';
import { AdminPage, FilterChip, FilterRow } from '@/components/admin/admin-ui';
import { formatDateTimeIST } from '@/lib/format';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Emails' };

const STATUSES = ['SENT', 'FAILED', 'SKIPPED'] as const;
const PAGE_SIZE = 100;
const VARIANT = { SENT: 'success', FAILED: 'danger', SKIPPED: 'neutral' } as const;

export default async function AdminEmailsPage({ searchParams }: { searchParams: Promise<{ status?: string; page?: string }> }) {
  await requireSuperAdmin();
  const sp = await searchParams;
  const status = STATUSES.find((s) => s === sp.status);
  const page = Math.max(1, Math.min(10_000, parseInt(sp.page ?? '1', 10) || 1));
  const where = status ? { status } : {};
  const [rows, total] = await Promise.all([
    db.emailLog.findMany({ where, orderBy: { createdAt: 'desc' }, take: PAGE_SIZE, skip: (page - 1) * PAGE_SIZE }),
    db.emailLog.count({ where }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const href = (s?: string, p = 1) => `/admin/emails?${new URLSearchParams({ ...(s ? { status: s } : {}), ...(p > 1 ? { page: String(p) } : {}) })}`;
  return (
    <AdminPage>
      <PageHeader title="Emails" description="Every email the platform tried to send. Skipped means email was switched off." />
      <FilterRow label="Status">
        <FilterChip href={href()} label="All" active={!status} />
        {STATUSES.map((s) => <FilterChip key={s} href={href(s)} label={s[0] + s.slice(1).toLowerCase()} active={status === s} />)}
      </FilterRow>
      <Card><CardContent className="pt-5">
        {rows.length === 0 ? <EmptyState dense icon={<Mail className="w-5 h-5" />} title="No emails here yet" body="Emails appear as soon as the platform sends one." /> : (
          <div className="overflow-x-auto">
            <table className="gg-table text-sm">
              <thead><tr><th>When</th><th>To</th><th>Subject</th><th>Status</th></tr></thead>
              <tbody>{rows.map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap">{formatDateTimeIST(r.createdAt)}</td><td>{r.to}</td>
                  <td>{r.subject}{r.error && <span className="block text-xs text-danger-500">{r.error}</span>}</td>
                  <td><Pill variant={VARIANT[r.status as keyof typeof VARIANT] ?? 'neutral'}>{r.status[0] + r.status.slice(1).toLowerCase()}</Pill></td>
                </tr>))}</tbody>
            </table>
          </div>
        )}
        {pages > 1 && <nav aria-label="Pages" className="mt-4 flex gap-4 text-sm font-semibold">
          {page > 1 && <a href={href(status, page - 1)} className="text-crimson-700 hover:underline">Newer</a>}
          <span>Page {page} of {pages}</span>
          {page < pages && <a href={href(status, page + 1)} className="text-crimson-700 hover:underline">Older</a>}
        </nav>}
      </CardContent></Card>
    </AdminPage>
  );
}
