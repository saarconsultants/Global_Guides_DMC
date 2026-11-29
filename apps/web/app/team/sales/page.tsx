import Link from 'next/link';
import { PageHeader } from '@/components/ui/page-header';
import { Card, CardContent } from '@/components/ui/card';
import { StatCard } from '@/components/ui/stat-card';
import { ButtonLink } from '@/components/ui/button';
import { redirect } from 'next/navigation';
import { requireAgency } from '@/lib/auth/ctx';
import { can } from '@/lib/auth/permissions';
import { salesByMonth } from '@/lib/db/reports';
import { getDisplayMoney } from '@/lib/money-server';
import { ArrowLeft, Download } from 'lucide-react';

export const dynamic = 'force-dynamic';

export default async function MonthlySalesPage() {
  const actor = await requireAgency();
  // Counsellors don't see agency-wide sales (role matrix); send them home instead of an error page.
  if (!can(actor.role, 'performance.viewAll')) redirect('/dashboard');
  const { fmt } = await getDisplayMoney();
  const months = await salesByMonth(actor.agencyId);
  const t = months.reduce((s, m) => ({ quotes: s.quotes + m.quotes, sent: s.sent + m.sent, won: s.won + m.won, booked: s.booked + m.booked, sales: s.sales + m.salesPaise }), { quotes: 0, sent: 0, won: 0, booked: 0, sales: 0n });
  const winRate = t.sent ? Math.round((t.won / t.sent) * 100) : 0;

  return (
    <div className="shell py-8 lg:py-10 space-y-6">
      <Link href="/settings/team" className="inline-flex items-center gap-1.5 min-h-8 text-sm text-[rgb(var(--text-secondary))] hover:text-ink"><ArrowLeft className="w-4 h-4" />Team performance</Link>
      <PageHeader
        title="Monthly sales"
        description="Quotes created each month (India time) over the last 12 months, and how many were sent, won and booked. Sales value is the customer price of won quotes."
        actions={<ButtonLink href="/api/export/sales" external variant="secondary" className="gap-1.5"><Download className="w-4 h-4" />Export CSV</ButtonLink>}
      />

      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <StatCard label="Quotes sent" value={String(t.sent)} sub="last 12 months" />
        <StatCard label="Won" value={String(t.won)} sub={`${winRate}% of sent`} />
        <StatCard label="Booked" value={String(t.booked)} sub="last 12 months" />
        <StatCard label="Sales value (won)" value={fmt(t.sales)} sub="last 12 months" mono />
      </div>

      <Card>
        <CardContent className="pt-2">
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Monthly sales table">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left label border-b border-border">
                  <th className="py-3 pr-4 font-semibold">Month</th>
                  <th className="py-3 pr-4 font-semibold text-right">Quotes</th>
                  <th className="py-3 pr-4 font-semibold text-right">Sent</th>
                  <th className="py-3 pr-4 font-semibold text-right">Won</th>
                  <th className="py-3 pr-4 font-semibold text-right">Booked</th>
                  <th className="py-3 pr-4 font-semibold text-right whitespace-nowrap">Win rate</th>
                  <th className="py-3 font-semibold text-right whitespace-nowrap">Sales value</th>
                </tr>
              </thead>
              <tbody>
                {months.map((m) => (
                  <tr key={m.month} className="border-b border-border-subtle">
                    <td className="py-3 pr-4 font-medium text-ink whitespace-nowrap">{m.label}</td>
                    <td className="py-3 pr-4 text-right tnum">{m.quotes}</td>
                    <td className="py-3 pr-4 text-right tnum">{m.sent}</td>
                    <td className="py-3 pr-4 text-right tnum font-semibold text-ink">{m.won}</td>
                    <td className="py-3 pr-4 text-right tnum">{m.booked}</td>
                    <td className="py-3 pr-4 text-right tnum text-[rgb(var(--text-secondary))]">{m.sent ? `${Math.round((m.won / m.sent) * 100)}%` : '—'}</td>
                    <td className="py-3 text-right money whitespace-nowrap">{fmt(m.salesPaise)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-border-subtle font-semibold text-ink">
                  <td className="py-3 pr-4">Total</td>
                  <td className="py-3 pr-4 text-right tnum">{t.quotes}</td>
                  <td className="py-3 pr-4 text-right tnum">{t.sent}</td>
                  <td className="py-3 pr-4 text-right tnum">{t.won}</td>
                  <td className="py-3 pr-4 text-right tnum">{t.booked}</td>
                  <td className="py-3 pr-4 text-right tnum">{t.sent ? `${winRate}%` : '—'}</td>
                  <td className="py-3 text-right money whitespace-nowrap">{fmt(t.sales)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
