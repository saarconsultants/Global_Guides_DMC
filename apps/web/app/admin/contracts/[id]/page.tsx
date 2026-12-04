// Admin › Contracts › one contract: everything the converter read from the PDF, laid out to compare
// against it, the converter's review flags, a price tester, and Make live / Take offline / Delete.
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AdminPage } from '@/components/admin/admin-ui';
import { ButtonLink } from '@/components/ui/button';
import { ContractActions, ContractPriceTester } from '@/components/admin/contract-review';
import { db } from '@/lib/db/client';
import { requireSuperAdmin } from '@/lib/auth/ctx';
import { contractSchema, MEAL_LABEL } from '@/lib/contracts/schema';
import { formatDateTimeIST } from '@/lib/format';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Contract' };

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="rounded-lg border border-border-subtle bg-surface p-4 space-y-2"><h2 className="font-bold text-ink">{title}</h2>{children}</section>
);
const Table = ({ head, rows }: { head: string[]; rows: Array<Array<React.ReactNode>> }) => rows.length === 0 ? <p className="text-sm text-[rgb(var(--text-secondary))]">None.</p> : (
  <div className="overflow-x-auto"><table className="w-full text-sm tnum"><thead className="text-left text-xs text-[rgb(var(--text-secondary))]"><tr>{head.map((h) => <th key={h} className="py-1 pr-3">{h}</th>)}</tr></thead>
    <tbody className="divide-y divide-border-subtle">{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className="py-1 pr-3 align-top">{c}</td>)}</tr>)}</tbody></table></div>
);
const usd = (n: number) => `$${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
const ages = (a?: number, b?: number) => (a === undefined && b === undefined ? '' : ` (${a ?? 0}–${b ?? '?'})`);

export default async function ContractPage({ params }: { params: Promise<{ id: string }> }) {
  await requireSuperAdmin();
  const { id } = await params;
  const row = await db.rateContract.findUnique({ where: { id } });
  if (!row) notFound();
  const c = contractSchema.parse(JSON.parse(row.data));
  const checker = row.checkedById ? await db.user.findUnique({ where: { id: row.checkedById }, select: { email: true } }) : null;
  const roomName = (code: string) => c.rooms.find((r) => r.code === code)?.name ?? code;
  return (
    <AdminPage>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href={"/admin/contracts" as any} className="text-sm font-semibold text-crimson-700 hover:underline">← Contracts</Link>
          <h1 className="mt-1 text-2xl font-bold text-ink">{c.resort.name}</h1>
          <p className="text-sm text-[rgb(var(--text-secondary))]">{[c.title, c.resort.location, c.resort.stars && `${c.resort.stars}★`, c.resort.inhabitedIsland && 'local island'].filter(Boolean).join(' · ')}</p>
          <p className="text-sm">Markets <b>{c.markets.join(', ')}</b> · stays <b>{c.stayWindow.from} → {c.stayWindow.to}</b> · book {c.bookingWindow.from ? `from ${c.bookingWindow.from} ` : ''}{c.bookingWindow.to ? `by ${c.bookingWindow.to}` : '(open)'} · min {c.minNights} night{c.minNights > 1 ? 's' : ''}</p>
          <p className="text-xs text-[rgb(var(--text-secondary))]">From {c.supplier} · PDF: {c.sourceFiles.join(', ')} · status <b>{row.status.toLowerCase()}</b>{row.checkedAt ? ` · checked ${formatDateTimeIST(row.checkedAt)}${checker ? ` by ${checker.email}` : ''}` : ''}</p>
        </div>
        <div className="flex flex-wrap items-start gap-2">
          <ButtonLink size="sm" href={`/admin/contracts/${row.id}/edit`}>Edit rates</ButtonLink>
          <ContractActions id={row.id} status={row.status} flags={c.reviewFlags.length} />
        </div>
      </div>

      {c.reviewFlags.length > 0 && (
        <section className="rounded-lg border border-amber-400 bg-amber-50 p-4">
          <h2 className="font-bold text-amber-900">Check these against the PDF ({c.reviewFlags.length})</h2>
          <ul className="mt-2 list-disc pl-5 text-sm text-amber-950 space-y-1">{c.reviewFlags.map((f, i) => <li key={i}>{f}</li>)}</ul>
        </section>
      )}

      <ContractPriceTester id={row.id} from={c.stayWindow.from} />

      <Section title="Rooms">
        <Table head={['Code', 'Room', 'Price covers', 'Allowed guests', 'Note']} rows={c.rooms.map((r) => [r.code, r.name, `${r.baseOccupancy}`, r.occupancy.map((o) => `${o.adults}A${o.children ? `+${o.children}C` : ''}`).join(' / '), r.note ?? ''])} />
      </Section>
      <Section title="Seasons">
        <Table head={['Code', 'Dates', 'Min nights']} rows={c.periods.map((p) => [p.code, p.ranges.map((r) => `${r.from} → ${r.to}`).join(' · '), p.minNights ?? ''])} />
        {(c.noCheckIn.length > 0 || c.noCheckOut.length > 0 || c.blackouts.length > 0) && (
          <p className="text-sm">{c.noCheckIn.length > 0 && <>No check-in: {c.noCheckIn.join(', ')}. </>}{c.noCheckOut.length > 0 && <>No check-out: {c.noCheckOut.join(', ')}. </>}{c.blackouts.length > 0 && <>Closed: {c.blackouts.map((b) => `${b.from} → ${b.to}`).join(', ')}.</>}</p>
        )}
      </Section>
      <Section title="Room prices (per room per night, net USD)">
        <Table head={['Room', 'Season', 'Meals', 'Price', 'Single', 'From nights']} rows={c.rates.map((r) => [roomName(r.room), r.period, MEAL_LABEL[r.mealPlan], usd(r.price), r.single !== undefined ? usd(r.single) : '', r.minNights ?? ''])} />
      </Section>
      {c.packageRates.length > 0 && (
        <Section title="Packages (per room, net USD)">
          <Table head={['Room', 'Check-in season', 'Meals', 'Nights', 'Price', 'Extra night']} rows={c.packageRates.map((p) => [roomName(p.room), p.period, MEAL_LABEL[p.mealPlan], p.nights, usd(p.price), p.extraNight ? usd(p.extraNight) : 'fixed length'])} />
        </Section>
      )}
      <Section title="Extra guests (per person per night)">
        <Table head={['Who', 'Ages', 'Price', 'Rooms', 'Seasons', 'Meals', 'Rule']} rows={c.extraGuests.map((g) => [g.type, `${g.ageFrom}–${g.ageTo}`, g.notAllowed ? 'not allowed' : usd(g.price), g.rooms.join(', ') || 'all', g.periods.join(', ') || 'all', g.mealPlans.map((m) => MEAL_LABEL[m]).join(', ') || 'all', [g.nth && `child ${g.nth.from}–${g.nth.to}`, g.sharing && 'charged when sharing'].filter(Boolean).join(', ')])} />
      </Section>
      {c.mealSupplements.length > 0 && (
        <Section title="Meal upgrades (per person per night)">
          <Table head={['From', 'To', 'Adult', 'Child', 'Seasons']} rows={c.mealSupplements.map((s) => [MEAL_LABEL[s.from], MEAL_LABEL[s.to], usd(s.adult), s.child !== undefined ? `${usd(s.child)}${ages(s.childAgeFrom, s.childAgeTo)}` : '', s.periods.join(', ') || 'all'])} />
        </Section>
      )}
      <Section title="Transfers (per person, return)">
        <Table head={['Transfer', 'Adult', 'Child', 'Infant', 'Free for', 'Rooms', 'Check-in dates']} rows={c.transfers.map((t) => [`${t.name}${t.mandatory ? ' (compulsory)' : ''}${t.oneWay ? ' · printed one way, doubled' : ''}`, t.included ? 'included' : usd(t.adult), t.child !== undefined ? `${usd(t.child)}${ages(t.childAgeFrom, t.childAgeTo)}` : '', usd(t.infant), t.includedPerRoom !== undefined ? `${t.includedPerRoom} per room` : '', t.rooms.join(', ') || 'all', [t.checkInFrom, t.checkInTo].some(Boolean) ? `${t.checkInFrom ?? '…'} → ${t.checkInTo ?? '…'}` : ''])} />
      </Section>
      {c.festive.length > 0 && (
        <Section title="Compulsory festive dinners (per person)">
          <Table head={['Date', 'Dinner', 'Adult', 'Child', 'Free children']} rows={c.festive.map((f) => [f.date, f.name, usd(f.adult), f.child !== undefined ? `${usd(f.child)}${ages(f.childAgeFrom, f.childAgeTo)}` : '', f.freeChildren ?? ''])} />
        </Section>
      )}
      <Section title="Offers, surcharges and taxes">
        <Table head={['Offer', 'Discount', 'Rule']} rows={c.offers.map((o) => [o.name, `${o.pct}% off ${o.appliesTo === 'room' ? 'room' : 'room and meals'}`, [o.daysBefore !== undefined && `book ${o.daysBefore}+ days ahead`, o.bookBy && `book by ${o.bookBy}`, (o.stayFrom || o.stayTo) && `stays ${o.stayFrom ?? '…'} → ${o.stayTo ?? '…'}`, o.minNights && `${o.minNights}+ nights`].filter(Boolean).join(', ')])} />
        {c.shortStaySupplements.length > 0 && <p className="text-sm">Short stays: {c.shortStaySupplements.map((s) => `${usd(s.perRoomNight)} per room per night up to ${s.maxNights} night${s.maxNights > 1 ? 's' : ''}`).join('; ')}.</p>}
        <p className="text-sm">Taxes: <b>{c.taxes.included ? 'included in the prices' : 'added (service charge 10%, TGST 17%)'}</b>; green tax <b>{c.taxes.greenTaxIncluded ?? c.taxes.included ? 'included' : `added ($${c.resort.inhabitedIsland ? 6 : 12} per person per night)`}</b>.{c.taxes.note && <span className="text-[rgb(var(--text-secondary))]"> PDF says: “{c.taxes.note}”</span>}</p>
      </Section>
      <Section title="Terms and notes">
        {c.inclusions.length > 0 && <div className="text-sm"><b>Includes:</b> <ul className="list-disc pl-5">{c.inclusions.map((x, i) => <li key={i}>{x}</li>)}</ul></div>}
        {c.cancellation && <p className="text-sm"><b>Cancellation:</b> {c.cancellation}</p>}
        {c.payment && <p className="text-sm"><b>Payment:</b> {c.payment}</p>}
        {c.notes.length > 0 && <div className="text-sm"><b>Not priced automatically (read before confirming a booking):</b> <ul className="list-disc pl-5">{c.notes.map((x, i) => <li key={i}>{x}</li>)}</ul></div>}
      </Section>
    </AdminPage>
  );
}
