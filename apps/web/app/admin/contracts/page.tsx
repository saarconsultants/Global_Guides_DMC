// Admin › Contracts: offline supplier rate contracts (Maldives resorts). Import the converted JSON
// files, check each against its PDF, then make it live: live contracts appear in hotel search for
// their city and are booked on request (staff confirm with the resort in Admin › Bookings).
import Link from 'next/link';
import { AdminPage, FilterChip, GhostEmpty } from '@/components/admin/admin-ui';
import { ContractImport } from '@/components/admin/contract-import';
import { db } from '@/lib/db/client';
import { requireSuperAdmin } from '@/lib/auth/ctx';
import { todayIST } from '@/lib/format';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Contracts' };

const VIEWS = { draft: 'To check', live: 'Live', off: 'Offline', all: 'All' } as const;

export default async function ContractsPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  await requireSuperAdmin();
  const { view = 'draft' } = await searchParams;
  const status = view === 'live' ? 'LIVE' : view === 'off' ? 'OFF' : view === 'all' ? undefined : 'DRAFT';
  const [rows, counts] = await Promise.all([
    db.rateContract.findMany({ where: status ? { status } : {}, orderBy: [{ resortName: 'asc' }, { stayTo: 'asc' }], select: { id: true, resortName: true, title: true, markets: true, stayFrom: true, stayTo: true, bookTo: true, status: true, flagCount: true, sourceFiles: true } }),
    db.rateContract.groupBy({ by: ['status'], _count: true }),
  ]);
  const count = (s: string) => counts.find((c) => c.status === s)?._count ?? 0;
  const today = todayIST();
  return (
    <AdminPage>
      <div>
        <h1 className="text-2xl font-bold text-ink">Contracts</h1>
        <p className="mt-1 text-sm text-[rgb(var(--text-secondary))]">Resort rate contracts from offline suppliers. Check each one against its PDF before making it live. Live contracts show in Maldives hotel search and are booked on request.</p>
      </div>
      <ContractImport />
      <div className="flex flex-wrap gap-2">
        {Object.entries(VIEWS).map(([k, label]) => (
          <FilterChip key={k} href={`/admin/contracts?view=${k}`} label={label} active={view === k} count={k === 'all' ? undefined : count(k === 'draft' ? 'DRAFT' : k.toUpperCase())} />
        ))}
      </div>
      {rows.length === 0 ? <GhostEmpty title="No contracts here" body="Import converted contract files above." /> : (
        <div className="overflow-x-auto rounded-lg border border-border-subtle bg-surface">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-[rgb(var(--text-secondary))]">
              <tr><th className="p-3">Resort</th><th className="p-3">Markets</th><th className="p-3">Stays</th><th className="p-3">Book by</th><th className="p-3">To check</th><th className="p-3">Status</th></tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="p-3"><Link href={`/admin/contracts/${r.id}` as any} className="font-semibold text-crimson-700 hover:underline">{r.resortName}</Link>{r.title && <span className="block text-xs text-[rgb(var(--text-secondary))]">{r.title}</span>}</td>
                  <td className="p-3 text-xs">{r.markets.replaceAll(',', ', ')}</td>
                  <td className="p-3 tnum whitespace-nowrap">{r.stayFrom} → {r.stayTo}{r.stayTo < today && <span className="block text-xs text-danger-500">ended</span>}</td>
                  <td className="p-3 tnum whitespace-nowrap">{r.bookTo ?? 'open'}{r.bookTo && r.bookTo < today && <span className="block text-xs text-danger-500">closed</span>}</td>
                  <td className="p-3">{r.flagCount ? <span className="font-semibold text-amber-900">{r.flagCount} flag{r.flagCount > 1 ? 's' : ''}</span> : '—'}</td>
                  <td className="p-3 text-xs font-bold">{r.status === 'DRAFT' ? 'Draft' : r.status === 'LIVE' ? 'Live' : 'Offline'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AdminPage>
  );
}
