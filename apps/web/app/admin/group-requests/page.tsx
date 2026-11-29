import { db } from '@/lib/db/client';
import { requireSuperAdmin } from '@/lib/auth/ctx';
import { PageHeader } from '@/components/ui/page-header';
import { Card, CardContent } from '@/components/ui/card';
import { Pill } from '@/components/ui/pill';
import { EmptyState } from '@/components/ui/empty-state';
import { Users } from 'lucide-react';
import { statusLabel } from '@/lib/labels';
import { AdminPage, Disclosure, PrintedDate } from '@/components/admin/admin-ui';

export const dynamic = 'force-dynamic';

// Platform inbox: ad-hoc group quote requests from every agency (Lead.source = 'group_request').
// Each one is also emailed to PLATFORM_ALERT_EMAIL when it arrives. Agency lead pages are
// tenant-scoped, so the brief is shown here in full.
export default async function AdminGroupRequestsPage() {
  await requireSuperAdmin();
  const rows = await db.lead.findMany({
    where: { source: { in: ['group_request', 'adhoc-group'] } },   // 'adhoc-group' = requests saved before the inbox existed
    orderBy: { createdAt: 'desc' },
    take: 100,
    select: {
      id: true, customerName: true, destinations: true, status: true, adults: true, createdAt: true,
      agency: { select: { name: true, code: true, email: true } },
      notes: { orderBy: { createdAt: 'asc' }, take: 1, select: { body: true } },
    },
  });

  return (
    <AdminPage>
      <PageHeader title="Group quote requests" description="Ad-hoc group requests sent by agencies, newest first. Reply to the agency by email." />
      {rows.length === 0 ? (
        <Card><CardContent className="pt-2"><EmptyState dense icon={<Users className="w-7 h-7" />} title="No group requests yet" body="Requests sent from Holidays, Ad-hoc group appear here." /></CardContent></Card>
      ) : (
        <div className="space-y-3">
          {rows.map((r) => (
            <Card key={r.id}>
              <CardContent className="pt-5">
                <div className="flex flex-wrap items-center gap-2 mb-2">
                  <Pill variant="neutral">{statusLabel(r.status)}</Pill>
                  <span className="text-[rgb(var(--text-secondary))]"><PrintedDate d={r.createdAt} className="text-[11.5px]" /></span>
                </div>
                <h2 className="text-[16px] font-bold text-ink leading-snug break-words">{r.customerName}</h2>
                <p className="text-[13px] text-[rgb(var(--text-secondary))] mt-1">
                  {r.destinations}{r.adults ? ` · about ${r.adults} travellers` : ''} · {r.agency.name} ({r.agency.code})
                  {r.agency.email && <> · <a href={`mailto:${r.agency.email}`} className="text-crimson-700 hover:underline">{r.agency.email}</a></>}
                </p>
                {r.notes[0]?.body && (
                  <Disclosure summary="Show brief" className="mt-2">
                    <pre className="max-h-72 overflow-auto rounded-md bg-surface-2 border border-border-subtle p-3 text-[12px] leading-relaxed whitespace-pre-wrap break-words text-ink-soft font-sans">{r.notes[0].body}</pre>
                  </Disclosure>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </AdminPage>
  );
}
