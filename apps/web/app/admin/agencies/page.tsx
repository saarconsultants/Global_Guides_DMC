import { db } from '@/lib/db/client';
import type { Prisma } from '@prisma/client';
import { requireSuperAdmin } from '@/lib/auth/ctx';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { Pill } from '@/components/ui/pill';
import { Button, ButtonLink } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState } from '@/components/ui/empty-state';
import { StatCard } from '@/components/ui/stat-card';
import { formatINR } from '@/lib/utils';
import { statusLabel } from '@/lib/labels';
import { AdminPage, CodeLink, FilterChip, FilterRow, PrintedDate, RowFact } from '@/components/admin/admin-ui';
import { Building2, Plus, ArrowRight, Search } from 'lucide-react';
import Link from 'next/link';

export const dynamic = 'force-dynamic';

const statusVariant: Record<string, 'success' | 'warning' | 'danger' | 'neutral'> = {
  ACTIVE: 'success', PENDING: 'warning', SUSPENDED: 'danger',
};

export const metadata = { title: 'Agencies' };

const PAGE_SIZE = 50;
const STATUSES = ['ACTIVE', 'PENDING', 'SUSPENDED'] as const;

interface Props { searchParams: Promise<{ q?: string; status?: string; page?: string }> }

export default async function AdminAgenciesPage({ searchParams }: Props) {
  await requireSuperAdmin();
  const sp = await searchParams;
  const q = (sp.q ?? '').trim().slice(0, 80);
  const status = STATUSES.find((s) => s === sp.status);
  const page = Math.max(1, Math.min(10_000, parseInt(sp.page ?? '1', 10) || 1));
  const where: Prisma.AgencyWhereInput = {
    ...(q ? { OR: [{ name: { contains: q, mode: 'insensitive' } }, { code: { contains: q, mode: 'insensitive' } }, { email: { contains: q, mode: 'insensitive' } }] } : {}),
    ...(status ? { status } : {}),
  };

  // Stat cards cover every agency, whatever the search or page.
  const [rows, matching, byStatus, positive, owed] = await Promise.all([
    db.agency.findMany({
      where, orderBy: { createdAt: 'desc' }, take: PAGE_SIZE, skip: (page - 1) * PAGE_SIZE,
      include: { _count: { select: { users: true, proposals: true, bookings: true } } },
    }),
    db.agency.count({ where }),
    db.agency.groupBy({ by: ['status'], _count: { _all: true } }),
    db.agency.aggregate({ where: { walletPaise: { gt: 0 } }, _sum: { walletPaise: true } }),
    db.agency.aggregate({ where: { walletPaise: { lt: 0 } }, _sum: { walletPaise: true }, _count: { _all: true } }),
  ]);
  const countOf = (s: string) => byStatus.find((g) => g.status === s)?._count._all ?? 0;
  const total = byStatus.reduce((n, g) => n + g._count._all, 0);
  const owedPaise = -(owed._sum.walletPaise ?? 0n);
  const pages = Math.max(1, Math.ceil(matching / PAGE_SIZE));
  const href = (o: { q?: string; status?: string; page?: number }) => {
    const p = new URLSearchParams();
    const qq = o.q ?? q, st = o.status === undefined ? status : o.status;
    if (qq) p.set('q', qq);
    if (st) p.set('status', st);
    if (o.page && o.page > 1) p.set('page', String(o.page));
    const s = p.toString();
    return `/admin/agencies${s ? `?${s}` : ''}`;
  };

  return (
    <AdminPage>
      <PageHeader
        title="Agencies"
        description="Every agency on the platform. Onboard one yourself or share the signup link."
        actions={
          <ButtonLink href="/admin/agencies/new" className="gap-1.5"><Plus className="w-4 h-4" />Onboard agency</ButtonLink>
        }
      />

      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <StatCard label="Total agencies" value={String(total)} sub={`${countOf('ACTIVE')} active · ${countOf('SUSPENDED')} suspended`} />
        <StatCard label="Pending" value={String(countOf('PENDING'))} sub="still onboarding" />
        <StatCard label="Money held" value={formatINR(positive._sum.walletPaise ?? 0n)} sub="positive wallet balances" mono />
        <StatCard label="Owed to us" value={formatINR(owedPaise)} sub={`${owed._count._all} agenc${owed._count._all === 1 ? 'y' : 'ies'} below zero`} mono />
      </div>

      <div className="space-y-3">
        <form action="/admin/agencies" method="get" role="search" className="flex flex-col sm:flex-row gap-2 sm:items-center">
          {status && <input type="hidden" name="status" value={status} />}
          <Input name="q" type="search" defaultValue={q} aria-label="Search agencies" placeholder="Search by name, code or email" className="sm:max-w-sm" />
          <Button type="submit" variant="secondary" className="gap-1.5"><Search className="w-4 h-4" />Search</Button>
          {q && <Link href={href({ q: '', page: 1 }) as any} className="inline-flex items-center min-h-8 text-[13px] font-semibold text-crimson-700 hover:underline">Clear search</Link>}
        </form>
        <FilterRow label="Status">
          <FilterChip href={href({ status: '', page: 1 })} label="All" active={!status} count={total} />
          {STATUSES.map((st) => <FilterChip key={st} href={href({ status: st, page: 1 })} label={statusLabel(st)} active={status === st} count={countOf(st)} />)}
        </FilterRow>
      </div>

      <Card>
        <CardContent className="pt-2">
          {rows.length === 0 && (q || status) ? (
            <EmptyState dense icon={<Search className="w-7 h-7" />} title="No agencies match" body="Try another search, or clear the filters." primary={{ label: 'Show all agencies', href: '/admin/agencies' }} />
          ) : rows.length === 0 ? (
            <EmptyState
              icon={<Building2 className="w-7 h-7" />}
              title="No agencies yet"
              body="Onboard an agency yourself or share the public signup link with travel agencies."
              primary={{ label: 'Onboard first agency', href: '/admin/agencies/new' }}
            />
          ) : (
            <>
              {/* Mobile + tablet: stacked rows */}
              <ul className="lg:hidden divide-y divide-border-subtle">
                {rows.map((a) => (
                  <li key={a.id} className="py-3.5 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <Link href={`/admin/agencies/${a.id}` as any} className="flex items-center gap-2.5 min-w-0">
                        <AgencyMark logoUrl={a.logoUrl} color={a.primaryColor} />
                        <span className="min-w-0">
                          <span className="block font-semibold text-ink truncate">{a.name}</span>
                          <span className="block font-mono text-[12px] font-bold text-crimson-700">{a.code}</span>
                        </span>
                      </Link>
                      <Pill variant={statusVariant[a.status] ?? 'neutral'}>{statusLabel(a.status)}</Pill>
                    </div>
                    <div className="grid grid-cols-3 gap-3">
                      <RowFact label="Proposals"><span className="tnum">{a._count.proposals}</span></RowFact>
                      <RowFact label="Markup"><span className="money">{a.markupPct}%</span></RowFact>
                      <RowFact label="Wallet"><span className={`money ${a.walletPaise < 0n ? 'text-danger-500' : ''}`}>{formatINR(a.walletPaise)}</span>{a.creditLimitPaise > 0n && <span className="block text-[12px] font-normal text-[rgb(var(--text-secondary))]">{creditUse(a.walletPaise, a.creditLimitPaise)}</span>}</RowFact>
                    </div>
                    <div className="flex items-center justify-between gap-3 text-[13px] text-[rgb(var(--text-secondary))]">
                      <span>Joined <PrintedDate d={a.createdAt} /></span>
                      <Link href={`/admin/agencies/${a.id}` as any} className="inline-flex items-center gap-1 min-h-8 font-semibold text-crimson-700 hover:underline">Open <ArrowRight className="w-3.5 h-3.5" /></Link>
                    </div>
                  </li>
                ))}
              </ul>

              {/* Desktop: table */}
              <div className="hidden lg:block overflow-x-auto" tabIndex={0} role="region" aria-label="Agencies table">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left label border-b border-border">
                      <th className="py-3 pr-4 font-semibold">Code</th>
                      <th className="py-3 pr-4 font-semibold w-full">Agency</th>
                      <th className="py-3 pr-4 font-semibold">Status</th>
                      <th className="py-3 pr-4 font-semibold text-right">Users</th>
                      <th className="py-3 pr-4 font-semibold text-right">Proposals</th>
                      <th className="py-3 pr-4 font-semibold text-right">Bookings</th>
                      <th className="py-3 pr-4 font-semibold text-right">Markup</th>
                      <th className="py-3 pr-4 font-semibold text-right">Wallet</th>
                      <th className="py-3 pr-4 font-semibold text-right whitespace-nowrap">Credit limit</th>
                      <th className="py-3 pr-4 font-semibold">Joined</th>
                      <th className="py-3 pr-4 font-semibold"><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((a) => (
                      <tr key={a.id} className="border-b border-border-subtle hover:bg-surface-2 transition-colors group">
                        <td className="py-3 pr-4"><CodeLink href={`/admin/agencies/${a.id}`} code={a.code} /></td>
                        <td className="py-3 pr-4 font-medium">
                          <Link href={`/admin/agencies/${a.id}` as any} className="inline-flex items-center gap-2 hover:text-crimson-700 transition-colors">
                            <AgencyMark logoUrl={a.logoUrl} color={a.primaryColor} />
                            <span>
                              {a.name}
                              <span className="block text-xs text-[rgb(var(--text-secondary))] font-normal">/{a.slug}</span>
                            </span>
                          </Link>
                        </td>
                        <td className="py-3 pr-4"><Pill variant={statusVariant[a.status] ?? 'neutral'}>{statusLabel(a.status)}</Pill></td>
                        <td className="py-3 pr-4 tnum text-right">{a._count.users}</td>
                        <td className="py-3 pr-4 tnum text-right">{a._count.proposals}</td>
                        <td className="py-3 pr-4 tnum text-right">{a._count.bookings}</td>
                        <td className="py-3 pr-4 money text-right whitespace-nowrap">{a.markupPct}%</td>
                        <td className={`py-3 pr-4 money text-right whitespace-nowrap ${a.walletPaise < 0n ? 'text-danger-500' : ''}`}>{formatINR(a.walletPaise)}</td>
                        <td className="py-3 pr-4 text-right whitespace-nowrap text-[13px]">{a.creditLimitPaise > 0n ? <><span className="money">{formatINR(a.creditLimitPaise)}</span><span className="block text-[12px] text-[rgb(var(--text-secondary))]">{creditUse(a.walletPaise, a.creditLimitPaise)}</span></> : <span className="text-[rgb(var(--text-tertiary))]">Prepaid</span>}</td>
                        <td className="py-3 pr-4 text-[rgb(var(--text-secondary))]"><PrintedDate d={a.createdAt} /></td>
                        <td className="py-3 pr-4 text-right">
                          <Link href={`/admin/agencies/${a.id}` as any} className="text-xs font-semibold text-crimson-700 hover:underline opacity-100 [@media(hover:hover)_and_(pointer:fine)]:lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100 transition-opacity inline-flex items-center gap-1 min-h-6 hit-area whitespace-nowrap">Open <ArrowRight className="w-3 h-3" /></Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {pages > 1 && (
        <nav aria-label="Agency pages" className="flex items-center justify-between gap-3 text-sm">
          {page > 1 ? <Link href={href({ page: page - 1 }) as any} className="inline-flex items-center min-h-8 font-semibold text-crimson-700 hover:underline">Previous</Link> : <span />}
          <span className="text-[rgb(var(--text-secondary))]">Page {page} of {pages} · {matching} agencies</span>
          {page < pages ? <Link href={href({ page: page + 1 }) as any} className="inline-flex items-center min-h-8 font-semibold text-crimson-700 hover:underline">Next</Link> : <span />}
        </nav>
      )}
    </AdminPage>
  );
}

/** "40% of limit used" when the wallet is below zero, else "limit unused". */
function creditUse(wallet: bigint, limit: bigint): string {
  if (wallet >= 0n) return 'limit unused';
  return `${Number((-wallet * 100n) / limit)}% of limit used`;
}

function AgencyMark({ logoUrl, color }: { logoUrl: string | null; color: string | null }) {
  return logoUrl
    ? <img src={logoUrl} alt="" className="w-7 h-7 shrink-0 rounded object-cover bg-white border border-border-subtle" />
    : <span className="w-7 h-7 shrink-0 rounded-full border border-border-subtle" style={{ background: color ?? '#0369A1' }} />;
}
