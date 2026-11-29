import type { Metadata } from 'next';
import Link from 'next/link';
import { Download } from 'lucide-react';
import { PageHeader } from '@/components/ui/page-header';
import { Card, CardContent } from '@/components/ui/card';
import { StatCard } from '@/components/ui/stat-card';
import { FilterChip } from '@/components/ui/filter-bar';
import { EmptyState } from '@/components/ui/empty-state';
import { Pill } from '@/components/ui/pill';
import { requireAgency } from '@/lib/auth/ctx';
import { can } from '@/lib/auth/permissions';
import { getDisplayMoney } from '@/lib/money-server';
import { formatTripDate } from '@/lib/format';
import { statusLabel } from '@/lib/labels';
import { loadAgencyReport, reportMonths, REPORT_PERIODS } from '@/lib/reports/agency';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Reports' };

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ months?: string }> }) {
  const actor = await requireAgency();
  const { fmt } = await getDisplayMoney();
  const months = reportMonths((await searchParams).months);
  const r = await loadAgencyReport(actor, months);
  const showCost = can(actor.role, 'cost.view');
  const won = r.funnel[3]!.count, sent = r.funnel[1]!.count;
  const csv = (table: string) => `/api/export/reports?table=${table}&months=${months}`;
  const maxMonth = r.byMonth.reduce((m, x) => (x.salesPaise > m ? x.salesPaise : m), 0n);

  return (
    <div className="shell py-8 lg:py-10 space-y-6">
      <PageHeader
        title={r.ownOnly ? 'Your reports' : 'Reports'}
        description={r.ownOnly ? 'Your own quotes, bookings and sales.' : 'Sales, conversion and money still to come in, from your proposals and bookings.'}
        actions={
          <div className="flex flex-wrap gap-2" role="group" aria-label="Period">
            {REPORT_PERIODS.map((m) => <FilterChip key={m} href={`/reports?months=${m}`} active={m === months}>Last {m} months</FilterChip>)}
          </div>
        }
      />

      <div className={`grid gap-4 grid-cols-2 ${showCost ? 'lg:grid-cols-5' : 'lg:grid-cols-4'}`}>
        <StatCard label="Bookings" value={String(r.total.bookings)} sub={`last ${months} months`} />
        <StatCard label="Sales" value={fmt(r.total.salesPaise)} sub="customer price of booked trips" money />
        {showCost && <StatCard label="Margin" value={fmt(r.total.marginPaise)} sub="your markup on those trips" money />}
        <StatCard label="Win rate" value={sent ? `${Math.round((won / sent) * 100)}%` : '—'} sub="accepted / quotes sent" />
        <StatCard label="Outstanding" value={fmt(r.outstandingPaise)} sub={`${r.outstanding.length} accepted or booked trip${r.outstanding.length === 1 ? '' : 's'}`} money />
      </div>

      <Section title="Sales by month" csv={csv('month')} note="Bookings made in each month (India time), not cancelled and not test bookings, at the price the customer was quoted.">
        <table className="w-full text-[13.5px] tnum">
          <thead><tr className="text-left label border-b border-border"><th className="py-3 pr-4">Month</th><th className="py-3 pr-4 text-right">Bookings</th><th className="py-3 pr-4 text-right">Sales</th>{showCost && <><th className="py-3 pr-4 text-right">Net cost</th><th className="py-3 pr-4 text-right">Margin</th></>}<th className="py-3 w-[30%] hidden md:table-cell"><span className="sr-only">Sales bar</span></th></tr></thead>
          <tbody>
            {[...r.byMonth].reverse().map((m) => (
              <tr key={m.key} className="border-b border-border-subtle">
                <td className="py-2.5 pr-4 font-bold text-ink whitespace-nowrap">{m.label}</td>
                <td className="py-2.5 pr-4 text-right">{m.bookings}</td>
                <td className="py-2.5 pr-4 text-right money whitespace-nowrap">{fmt(m.salesPaise)}</td>
                {showCost && <><td className="py-2.5 pr-4 text-right money whitespace-nowrap">{fmt(m.netPaise)}</td><td className="py-2.5 pr-4 text-right money whitespace-nowrap">{fmt(m.marginPaise)}</td></>}
                <td className="py-2.5 hidden md:table-cell" aria-hidden><div className="h-2 rounded-full bg-navy-100 overflow-hidden"><div className="h-full bg-ink" style={{ width: `${maxMonth > 0n ? Number((m.salesPaise * 100n) / maxMonth) : 0}%` }} /></div></td>
              </tr>
            ))}
            <tr className="font-bold"><td className="py-2.5 pr-4">Total</td><td className="py-2.5 pr-4 text-right">{r.total.bookings}</td><td className="py-2.5 pr-4 text-right money whitespace-nowrap">{fmt(r.total.salesPaise)}</td>{showCost && <><td className="py-2.5 pr-4 text-right money whitespace-nowrap">{fmt(r.total.netPaise)}</td><td className="py-2.5 pr-4 text-right money whitespace-nowrap">{fmt(r.total.marginPaise)}</td></>}<td className="hidden md:table-cell" /></tr>
          </tbody>
        </table>
      </Section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 items-start">
        <Section title="Quote to booking" csv={csv('funnel')} note="Quotes created in the period (replaced versions left out) and how far each one got.">
          <ol className="space-y-3 pt-2">
            {r.funnel.map((f) => (
              <li key={f.label}>
                <div className="flex items-baseline justify-between gap-3 text-[13.5px]"><span className="font-bold text-ink">{f.label}</span><span className="tnum"><span className="font-bold text-ink">{f.count}</span> <span className="text-[rgb(var(--text-secondary))]">· {f.pctOfCreated}%</span></span></div>
                <div className="mt-1 h-2 rounded-full bg-navy-100 overflow-hidden" aria-hidden><div className="h-full bg-crimson-700" style={{ width: `${f.pctOfCreated}%` }} /></div>
              </li>
            ))}
          </ol>
        </Section>

        <Section title={r.ownOnly ? 'Your numbers' : 'By team member'} csv={csv('staff')} note="Quotes created in the period, and bookings made in it, by who owns the proposal.">
          <table className="w-full text-[13.5px] tnum">
            <thead><tr className="text-left label border-b border-border"><th className="py-3 pr-3">Name</th><th className="py-3 pr-3 text-right">Quotes</th><th className="py-3 pr-3 text-right">Sent</th><th className="py-3 pr-3 text-right">Won</th><th className="py-3 pr-3 text-right">Booked</th><th className="py-3 text-right">Sales</th></tr></thead>
            <tbody>
              {r.byStaff.map((s) => (
                <tr key={s.userId} className="border-b border-border-subtle">
                  <td className="py-2.5 pr-3 font-bold text-ink">{s.userId === actor.userId ? `${s.name} (you)` : s.name}</td>
                  <td className="py-2.5 pr-3 text-right">{s.quotes}</td><td className="py-2.5 pr-3 text-right">{s.sent}</td>
                  <td className="py-2.5 pr-3 text-right">{s.won}{s.sent > 0 && <span className="text-[rgb(var(--text-tertiary))]"> · {s.winPct}%</span>}</td>
                  <td className="py-2.5 pr-3 text-right">{s.bookings}</td><td className="py-2.5 text-right money whitespace-nowrap">{fmt(s.salesPaise)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      </div>

      <Section title="Sales by destination" csv={csv('destination')} note="A trip to several cities counts once in each of them, so these rows add up to more than the total.">
        {r.byDestination.length === 0 ? <EmptyState dense title="No bookings in this period" body="Booked trips show here by destination." /> : (
          <table className="w-full text-[13.5px] tnum">
            <thead><tr className="text-left label border-b border-border"><th className="py-3 pr-4">Destination</th><th className="py-3 pr-4 text-right">Bookings</th><th className="py-3 text-right">Sales</th></tr></thead>
            <tbody>
              {r.byDestination.slice(0, 20).map((d) => (
                <tr key={d.key} className="border-b border-border-subtle"><td className="py-2.5 pr-4 font-bold text-ink">{d.label}</td><td className="py-2.5 pr-4 text-right">{d.bookings}</td><td className="py-2.5 text-right money whitespace-nowrap">{fmt(d.salesPaise)}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      <Section title="Outstanding" csv={csv('outstanding')} note="Accepted or booked trips travelling from 30 days ago on where the customer has paid less than the total through the proposal link. Payments you take outside the app are not recorded here.">
        {r.outstanding.length === 0 ? <EmptyState dense title="Nothing outstanding" body="Accepted and booked trips with money still to collect show here." /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13.5px] tnum">
              <thead><tr className="text-left label border-b border-border"><th className="py-3 pr-4">Quote</th><th className="py-3 pr-4">Customer</th><th className="py-3 pr-4">Travel</th><th className="py-3 pr-4">Stage</th><th className="py-3 pr-4 text-right">Total</th><th className="py-3 pr-4 text-right">Paid online</th><th className="py-3 text-right">Balance</th></tr></thead>
              <tbody>
                {r.outstanding.map((p) => (
                  <tr key={p.id} className="border-b border-border-subtle">
                    <td className="py-2.5 pr-4 font-mono text-[12.5px] font-bold"><Link href={`/itinerary/${p.id}/customize` as any} className="text-crimson-700 hover:underline">{p.code}</Link></td>
                    <td className="py-2.5 pr-4">{p.lead?.customerName ?? p.name}</td>
                    <td className="py-2.5 pr-4 font-mono text-[12.5px] whitespace-nowrap">{formatTripDate(p.travelDate)}</td>
                    <td className="py-2.5 pr-4"><Pill variant="success">{statusLabel(p.status)}</Pill></td>
                    <td className="py-2.5 pr-4 text-right money whitespace-nowrap">{fmt(p.pricePaise)}</td>
                    <td className="py-2.5 pr-4 text-right money whitespace-nowrap">{fmt(p.paidPaise)}</td>
                    <td className="py-2.5 text-right money whitespace-nowrap font-bold">{fmt(p.duePaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </div>
  );
}

function Section({ title, csv, note, children }: { title: string; csv: string; note: string; children: React.ReactNode }) {
  return (
    <section>
      <div className="flex items-end justify-between gap-3 mb-3">
        <h2 className="text-[18px] font-extrabold text-ink tracking-[-0.01em]">{title}</h2>
        <a href={csv} className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-crimson-700 hover:underline min-h-6 hit-area"><Download className="w-3.5 h-3.5" aria-hidden />CSV<span className="sr-only"> of {title}</span></a>
      </div>
      <Card><CardContent className="pt-3 overflow-x-auto">
        {children}
        <p className="mt-3 text-[12px] text-[rgb(var(--text-secondary))]">{note}</p>
      </CardContent></Card>
    </section>
  );
}
