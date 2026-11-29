import Link from 'next/link';
import type { Prisma } from '@prisma/client';
import { db } from '@/lib/db/client';
import { requireSuperAdmin } from '@/lib/auth/ctx';
import { PageHeader } from '@/components/ui/page-header';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { AdminPage, FilterChip, FilterRow } from '@/components/admin/admin-ui';
import { auditLabel, AUDIT_GROUPS } from '@/lib/admin/audit-labels';
import { formatDateTimeIST } from '@/lib/format';
import { formatRupeesExact } from '@/lib/admin/wallet-adjust';
import { ScrollText, X } from 'lucide-react';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 100;

interface Props { searchParams: Promise<{ group?: string; agency?: string; page?: string }> }

/** Short readable summary of the extra detail stored with an entry. */
function metaSummary(meta: string | null): string {
  if (!meta) return '';
  try {
    const m = JSON.parse(meta) as Record<string, unknown>;
    return Object.entries(m)
      .filter(([, v]) => v !== null && v !== undefined && v !== '')
      .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
      .join(' · ')
      .slice(0, 300);
  } catch { return meta.slice(0, 300); }
}

export default async function AdminAuditPage({ searchParams }: Props) {
  await requireSuperAdmin();
  const sp = await searchParams;
  const group = AUDIT_GROUPS.find((g) => g.key === sp.group)?.key;
  const agencyId = sp.agency && /^[a-z0-9]{1,40}$/i.test(sp.agency) ? sp.agency : undefined;
  const page = Math.max(1, Math.min(10_000, parseInt(sp.page ?? '1', 10) || 1));
  const where: Prisma.AdminAuditLogWhereInput = {
    ...(group ? { action: { startsWith: `${group}.` } } : {}),
    ...(agencyId ? { agencyId } : {}),
  };

  const [rows, total] = await Promise.all([
    db.adminAuditLog.findMany({ where, orderBy: { createdAt: 'desc' }, take: PAGE_SIZE, skip: (page - 1) * PAGE_SIZE }),
    db.adminAuditLog.count({ where }),
  ]);
  const ids = [...new Set(rows.map((r) => r.agencyId).filter((x): x is string => !!x).concat(agencyId ? [agencyId] : []))];
  const agencies = new Map((ids.length ? await db.agency.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : []).map((a) => [a.id, a.name]));
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const href = (o: { group?: string | null; agency?: string | null; page?: number }) => {
    const p = new URLSearchParams();
    const g = o.group === undefined ? group : o.group;
    const a = o.agency === undefined ? agencyId : o.agency;
    if (g) p.set('group', g);
    if (a) p.set('agency', a);
    if (o.page && o.page > 1) p.set('page', String(o.page));
    const q = p.toString();
    return `/admin/audit${q ? `?${q}` : ''}`;
  };

  return (
    <AdminPage>
      <PageHeader title="Audit log" description="Every change made from the platform admin: who, when, which agency, how much and why. Entries can't be edited or deleted here." />

      <div className="space-y-3">
        <FilterRow label="Show">
          <FilterChip href={href({ group: null, page: 1 })} label="Everything" active={!group} />
          {AUDIT_GROUPS.map((g) => <FilterChip key={g.key} href={href({ group: g.key, page: 1 })} label={g.label} active={group === g.key} />)}
        </FilterRow>
        {agencyId && (
          <p className="text-sm text-[rgb(var(--text-secondary))] inline-flex items-center gap-2">
            Only <span className="font-semibold text-ink">{agencies.get(agencyId) ?? 'this agency'}</span>
            <Link href={href({ agency: null, page: 1 }) as any} className="inline-flex items-center gap-1 min-h-8 font-semibold text-crimson-700 hover:underline"><X className="w-3.5 h-3.5" />Show all agencies</Link>
          </p>
        )}
      </div>

      <Card>
        <CardContent className="pt-2">
          {rows.length === 0 ? (
            <EmptyState dense icon={<ScrollText className="w-7 h-7" />} title="Nothing logged yet" body="Wallet entries, status changes, invites, look-only views and commission rule changes appear here." />
          ) : (
            <>
            {/* Phones: one entry per row; the six-column table needs a wide screen. */}
            <ul className="md:hidden divide-y divide-border-subtle">
              {rows.map((r) => (
                <li key={r.id} className="py-3 space-y-1 text-sm">
                  <div className="flex items-start justify-between gap-3">
                    <span className="font-medium text-ink">{auditLabel(r.action)}</span>
                    {r.amountPaise != null && <span className="money whitespace-nowrap">{formatRupeesExact(r.amountPaise)}</span>}
                  </div>
                  {r.agencyId && <Link href={href({ agency: r.agencyId, page: 1 }) as any} className="inline-flex min-h-8 items-center text-crimson-700 hover:underline">{agencies.get(r.agencyId) ?? 'Deleted agency'}</Link>}
                  {r.reason && <p className="text-ink">{r.reason}</p>}
                  {r.meta && <p className="text-[12px] text-[rgb(var(--text-secondary))] break-words">{metaSummary(r.meta)}</p>}
                  <p className="text-[12px] text-[rgb(var(--text-secondary))] break-all">{r.actorEmail ?? r.actorId} · {formatDateTimeIST(r.createdAt)}</p>
                </li>
              ))}
            </ul>
            <div className="hidden md:block overflow-x-auto" tabIndex={0} role="region" aria-label="Audit log table">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left label border-b border-border">
                    <th className="py-3 pr-4 font-semibold">When (India time)</th>
                    <th className="py-3 pr-4 font-semibold">Who</th>
                    <th className="py-3 pr-4 font-semibold">What</th>
                    <th className="py-3 pr-4 font-semibold">Agency</th>
                    <th className="py-3 pr-4 font-semibold text-right">Amount</th>
                    <th className="py-3 pr-4 font-semibold w-full">Reason and detail</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className="border-b border-border-subtle align-top">
                      <td className="py-3 pr-4 whitespace-nowrap text-[12.5px] text-[rgb(var(--text-secondary))]">{formatDateTimeIST(r.createdAt)}</td>
                      <td className="py-3 pr-4 whitespace-nowrap">{r.actorEmail ?? r.actorId}</td>
                      <td className="py-3 pr-4 whitespace-nowrap font-medium text-ink">{auditLabel(r.action)}</td>
                      <td className="py-3 pr-4 whitespace-nowrap">
                        {r.agencyId ? <Link href={href({ agency: r.agencyId, page: 1 }) as any} className="text-crimson-700 hover:underline">{agencies.get(r.agencyId) ?? 'Deleted agency'}</Link> : '—'}
                      </td>
                      <td className="py-3 pr-4 money text-right whitespace-nowrap">{r.amountPaise != null ? formatRupeesExact(r.amountPaise) : '—'}</td>
                      <td className="py-3 pr-4 text-[13px]">
                        {r.reason && <p className="text-ink">{r.reason}</p>}
                        {r.meta && <p className="text-[12px] text-[rgb(var(--text-secondary))] break-words">{metaSummary(r.meta)}</p>}
                        {!r.reason && !r.meta && '—'}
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
        <nav aria-label="Audit log pages" className="flex items-center justify-between gap-3 text-sm">
          {page > 1 ? <Link href={href({ page: page - 1 }) as any} className="inline-flex items-center min-h-8 font-semibold text-crimson-700 hover:underline">Newer</Link> : <span />}
          <span className="text-[rgb(var(--text-secondary))]">Page {page} of {pages} · {total} entries</span>
          {page < pages ? <Link href={href({ page: page + 1 }) as any} className="inline-flex items-center min-h-8 font-semibold text-crimson-700 hover:underline">Older</Link> : <span />}
        </nav>
      )}
    </AdminPage>
  );
}
