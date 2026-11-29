import { db } from '@/lib/db/client';
import { requireSuperAdmin } from '@/lib/auth/ctx';
import { revenueFilter, REVENUE_RANGES } from '@/lib/admin/commission-math';
import { Card, CardContent } from '@/components/ui/card';
import { Pill } from '@/components/ui/pill';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import { BOOKED_ONLY, listAllCommissions, platformCommissionTotalPaise } from '@/lib/db/commissions';
import { formatINR } from '@/lib/utils';
import { Download, X } from 'lucide-react';
import { AdminPage, FilterChip, FilterRow, GhostEmpty, PrintedDate } from '@/components/admin/admin-ui';
import { productLabel, PRODUCT_TYPES } from '@/components/admin/commission-labels';
import { statusLabel } from '@/lib/labels';
import Link from 'next/link';
import { ButtonLink } from '@/components/ui/button';

export const dynamic = 'force-dynamic';

interface Props { searchParams: Promise<{ days?: string; agency?: string; product?: string }> }

export const metadata = { title: 'Estimated commission' };

export default async function AdminRevenuePage({ searchParams }: Props) {
  await requireSuperAdmin();
  const f = revenueFilter(await searchParams);
  const { days } = f;
  // Window figures count booked trips only, like the all-time total and the CSV export.
  const where = { ...f.where, ...BOOKED_ONLY };

  const [totalAllTime, agg, byAgencyRows, byCatRows, rows, agencies] = await Promise.all([
    platformCommissionTotalPaise(),
    db.commissionEntry.aggregate({ where, _sum: { amountPaise: true }, _count: { _all: true } }),
    db.commissionEntry.groupBy({ by: ['agencyId'], where, _sum: { amountPaise: true }, _count: { _all: true } }),
    db.commissionEntry.groupBy({ by: ['productType'], where, _sum: { amountPaise: true } }),
    listAllCommissions({ where, take: 200 }),
    db.agency.findMany({ select: { id: true, name: true, code: true } }),
  ]);

  const totalWindow = agg._sum.amountPaise ?? 0n;
  const entryCount = agg._count._all;
  const agencyById = new Map(agencies.map((a) => [a.id, a]));
  const desc = (a: bigint, b: bigint) => (b > a ? 1 : b < a ? -1 : 0);
  const byAgency = byAgencyRows.map((g) => ({ id: g.agencyId, name: agencyById.get(g.agencyId)?.name ?? '—', amount: g._sum.amountPaise ?? 0n, count: g._count._all }));
  const topAgencies = [...byAgency].sort((a, b) => desc(a.amount, b.amount)).slice(0, 5);
  const maxAmt = topAgencies[0]?.amount || 1n;
  const topProducts = byCatRows.map((g) => [g.productType, g._sum.amountPaise ?? 0n] as const).sort((a, b) => desc(a[1], b[1]));
  const maxProd = topProducts[0]?.[1] || 1n;

  const windowLabel = REVENUE_RANGES.find((r) => r.key === days)?.label ?? '';
  const link = (o: { days?: string; agency?: string | null; product?: string | null }) => {
    const p = new URLSearchParams({ days: o.days ?? days });
    const agency = o.agency === undefined ? f.agency : o.agency;
    const product = o.product === undefined ? f.product : o.product;
    if (agency) p.set('agency', agency);
    if (product) p.set('product', product);
    return `/admin/revenue?${p}`;
  };
  const filteredAgency = f.agency ? agencyById.get(f.agency) : undefined;

  return (
    <AdminPage>
      <PageHeader
        title="Estimated commission"
        description="Commission on booked trips, worked out from the rules. It is an estimate for reporting: nothing is collected or deducted yet."
        actions={
          <>
            <span className="inline-flex items-center gap-2 h-9 px-3 rounded-md border border-border-subtle bg-surface text-[13px] text-[rgb(var(--text-secondary))]">
              All-time estimate <span className="money text-ink text-[14px]">{formatINR(totalAllTime)}</span>
            </span>
            <ButtonLink href={`/api/export/revenue?${f.query}`} external variant="secondary" className="gap-1.5"><Download className="w-4 h-4" />Export CSV</ButtonLink>
          </>
        }
      />

      <FilterRow label="Window">
        {REVENUE_RANGES.map((r) => <FilterChip key={r.key} href={link({ days: r.key })} label={r.label} active={days === r.key} />)}
        {(f.agency || f.product) && (
          <Link href={link({ agency: null, product: null }) as any} className="inline-flex items-center gap-1 min-h-8 ml-1 text-[13px] font-semibold text-crimson-700 hover:underline"><X className="w-3.5 h-3.5" />Clear filters</Link>
        )}
      </FilterRow>
      <FilterRow label="Product">
        <FilterChip href={link({ product: null })} label="All" active={!f.product} />
        {PRODUCT_TYPES.map((p) => <FilterChip key={p.value} href={link({ product: p.value })} label={p.label} active={f.product === p.value} />)}
      </FilterRow>
      {(byAgency.length > 0 || filteredAgency) && (
        <FilterRow label="Agency">
          <FilterChip href={link({ agency: null })} label="All" active={!f.agency} />
          {filteredAgency && !topAgencies.some((a) => a.id === f.agency) && <FilterChip href={link({})} label={filteredAgency.name} active />}
          {topAgencies.map((a) => <FilterChip key={a.id} href={link({ agency: a.id })} label={a.name} active={f.agency === a.id} />)}
        </FilterRow>
      )}

      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <StatCard label="Estimated commission" value={formatINR(totalWindow)} sub={windowLabel} mono />
        <StatCard label="Entries" value={String(entryCount)} sub={windowLabel} />
        <StatCard label="Avg per entry" value={formatINR(entryCount ? totalWindow / BigInt(entryCount) : 0n)} sub="estimated" mono />
        <StatCard label="Agencies" value={String(byAgency.length)} sub={windowLabel} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
        <Card>
          <CardContent className="pt-5">
            <h2 className="text-[15px] font-bold text-ink mb-3">Top agencies</h2>
            {topAgencies.length === 0 ? (
              <GhostEmpty title="Nothing yet" body="Agencies show up here once commission is estimated on their quotes." />
            ) : (
              <ul className="space-y-2.5">
                {topAgencies.map((a) => {
                  const pct = Number(a.amount * 100n / maxAmt);
                  return (
                    <li key={a.id}>
                      <div className="flex items-baseline justify-between gap-3 text-sm mb-1">
                        <Link href={link({ agency: a.id }) as any} className="font-medium text-ink hover:text-crimson-700 truncate">{a.name}</Link>
                        <span className="whitespace-nowrap text-[13px] text-[rgb(var(--text-secondary))]"><span className="money text-ink">{formatINR(a.amount)}</span> · {a.count}</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-surface-2 overflow-hidden"><div className="h-full bg-ink-soft" style={{ width: `${Math.max(2, pct)}%` }} /></div>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5">
            <h2 className="text-[15px] font-bold text-ink mb-3">Where it came from</h2>
            {topProducts.length === 0 ? (
              <GhostEmpty title="No breakdown yet" body="Commission by product appears once there are entries." />
            ) : (
              <ul className="space-y-2.5">
                {topProducts.map(([cat, amt]) => {
                  const pct = Number(amt * 100n / maxProd);
                  return (
                    <li key={cat}>
                      <div className="flex items-baseline justify-between gap-3 text-sm mb-1">
                        <Link href={link({ product: cat }) as any} className="font-medium text-ink hover:text-crimson-700">{productLabel(cat)}</Link>
                        <span className="money text-[13px] text-ink whitespace-nowrap">{formatINR(amt)}</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-surface-2 overflow-hidden"><div className="h-full bg-ink-soft" style={{ width: `${Math.max(2, pct)}%` }} /></div>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardContent className={rows.length === 0 ? 'pt-4 pb-4' : 'pt-2'}>
          {rows.length === 0 ? (
            <GhostEmpty title="No commission in this window" body="Try a longer time window, or clear filters." />
          ) : (
            <>
              {/* Mobile + tablet: stacked rows */}
              <ul className="lg:hidden divide-y divide-border-subtle">
                {rows.map((r) => {
                  const a = agencyById.get(r.agencyId);
                  return (
                    <li key={r.id} className="py-3 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-ink truncate">{a?.name ?? '—'}</p>
                        <p className="text-[12.5px] text-[rgb(var(--text-secondary))] mt-0.5"><PrintedDate d={r.createdAt} /> · <span className="font-mono">{r.proposal.code}</span> · {productLabel(r.productType)}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="money text-[16px] text-ink">{formatINR(r.amountPaise)}</p>
                        <p className="text-[12px] text-[rgb(var(--text-secondary))]">on <span className="money">{formatINR(r.basisPaise)}</span></p>
                      </div>
                    </li>
                  );
                })}
              </ul>

              {/* Desktop: table */}
              <div className="hidden lg:block overflow-x-auto" tabIndex={0} role="region" aria-label="Commission entries table">
                <table className="w-full text-sm">
                  <thead><tr className="text-left label border-b border-border"><th className="py-3 pr-4">Date</th><th className="py-3 pr-4">Agency</th><th className="py-3 pr-4">Proposal</th><th className="py-3 pr-4">Stage</th><th className="py-3 pr-4">Product</th><th className="py-3 pr-4 text-right">Basis</th><th className="py-3 pr-4 text-right">Amount</th><th className="py-3 w-full">Note</th></tr></thead>
                  <tbody>
                    {rows.map((r) => {
                      const a = agencyById.get(r.agencyId);
                      return (
                        <tr key={r.id} className="border-b border-border-subtle hover:bg-surface-2 transition-colors">
                          <td className="py-3 pr-4 text-[rgb(var(--text-secondary))]"><PrintedDate d={r.createdAt} /></td>
                          <td className="py-3 pr-4 whitespace-nowrap">{a ? <Link href={`/admin/agencies/${a.id}` as any} className="hover:text-crimson-700">{a.name}</Link> : '—'}</td>
                          <td className="py-3 pr-4 font-mono text-xs whitespace-nowrap">{r.proposal.code}</td>
                          <td className="py-3 pr-4 whitespace-nowrap text-[12.5px]">{statusLabel(r.proposal.status)}</td>
                          <td className="py-3 pr-4"><Pill variant="neutral">{productLabel(r.productType)}</Pill></td>
                          <td className="py-3 pr-4 money text-right whitespace-nowrap text-[rgb(var(--text-secondary))]">{formatINR(r.basisPaise)}</td>
                          <td className="py-3 pr-4 money text-right whitespace-nowrap text-ink">{formatINR(r.amountPaise)}</td>
                          <td className="py-3 text-xs text-[rgb(var(--text-secondary))]">{r.note ?? '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {entryCount > rows.length && <p className="text-xs text-[rgb(var(--text-secondary))] text-center pt-4">Showing the {rows.length} most recent of {entryCount}. Export CSV for all of them.</p>}
            </>
          )}
        </CardContent>
      </Card>
    </AdminPage>
  );
}
