// Agency reports (/reports and its CSV export), built only from Proposal and Booking rows.
// aggregateReport is pure (checked in agency.check.ts); loadAgencyReport fetches the rows for an actor,
// scoped like everything else: owner and ops see the agency, a counsellor sees their own proposals.
//
// Definitions (shown on the page too):
//   Sales        bookings made in the period, not cancelled and not test bookings, at the customer price.
//   Funnel       quotes created in the period (replaced versions left out) and how far each got.
//   Outstanding  accepted or booked quotes, travelling from 30 days ago on, where the customer has paid
//                less than the total through the proposal link (offline payments are not recorded).

import { db } from '@/lib/db/client';
import { proposalScope, can } from '@/lib/auth/permissions';
import type { ActorContext } from '@/lib/auth/ctx';
import { todayIST } from '@/lib/format';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const SENT = ['SENT', 'VIEWED', 'ACCEPTED', 'DECLINED', 'BOOKED'];
const WON = ['ACCEPTED', 'BOOKED'];

export interface ReportProposal {
  id: string; code: string; status: string; ownerUserId: string | null; createdAt: Date;
  sentAt: Date | null; lastViewedAt: Date | null; acceptedAt: Date | null; hasBooking: boolean;
}
export interface ReportBooking {
  bookedAt: Date; pricePaise: bigint; netCostPaise: bigint; markupPaise: bigint; ownerUserId: string | null; cities: string[];
}
export interface SalesRow { key: string; label: string; bookings: number; salesPaise: bigint; netPaise: bigint; marginPaise: bigint }
export interface StaffRow { userId: string; name: string; quotes: number; sent: number; won: number; bookings: number; salesPaise: bigint; marginPaise: bigint; winPct: number }
export interface FunnelStep { label: string; count: number; pctOfCreated: number }

const blank = (key: string, label: string): SalesRow => ({ key, label, bookings: 0, salesPaise: 0n, netPaise: 0n, marginPaise: 0n });
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);
export const monthKey = (d: Date) => todayIST(d).slice(0, 7);            // India month of an instant, "2026-11"
export const monthLabel = (key: string) => `${MONTHS[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;

/** The last `n` India months, oldest first, ending with the current one: ["2026-01", …, "2026-12"]. */
export function lastMonths(n: number, now = new Date()): string[] {
  const [y, m] = monthKey(now).split('-').map(Number) as [number, number];
  return Array.from({ length: n }, (_, i) => {
    const t = y * 12 + (m - 1) - (n - 1 - i);
    return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
  });
}

export function aggregateReport(input: {
  months: string[]; proposals: ReportProposal[]; bookings: ReportBooking[]; staff: Array<{ id: string; name: string }>;
}) {
  const { months, proposals, bookings, staff } = input;

  // Sales by month (every month in the window, even empty ones).
  const byMonth = new Map(months.map((k) => [k, blank(k, monthLabel(k))]));
  // Sales by destination: a multi-city trip counts once in each of its cities.
  const byCity = new Map<string, SalesRow>();
  const names = new Map(staff.map((s) => [s.id, s.name]));
  const byStaff = new Map<string, StaffRow>();
  const staffRow = (id: string | null) => {
    const key = id && names.has(id) ? id : id ? 'removed' : 'none';
    const name = key === 'removed' ? 'Former team member' : key === 'none' ? 'Not assigned' : names.get(key)!;
    let r = byStaff.get(key);
    if (!r) { r = { userId: key, name, quotes: 0, sent: 0, won: 0, bookings: 0, salesPaise: 0n, marginPaise: 0n, winPct: 0 }; byStaff.set(key, r); }
    return r;
  };
  for (const s of staff) staffRow(s.id);

  const add = (r: SalesRow, b: ReportBooking) => { r.bookings++; r.salesPaise += b.pricePaise; r.netPaise += b.netCostPaise; r.marginPaise += b.markupPaise; };
  for (const b of bookings) {
    const m = byMonth.get(monthKey(b.bookedAt));
    if (m) add(m, b);
    for (const c of new Set(b.cities.length ? b.cities : ['Not recorded'])) {
      if (!byCity.has(c)) byCity.set(c, blank(c, c));
      add(byCity.get(c)!, b);
    }
    const st = staffRow(b.ownerUserId);
    st.bookings++; st.salesPaise += b.pricePaise; st.marginPaise += b.markupPaise;
  }

  // Funnel and per-person quote counts from the quotes created in the window.
  const live = proposals.filter((p) => p.status !== 'SUPERSEDED');
  const isSent = (p: ReportProposal) => !!p.sentAt || !!p.lastViewedAt || SENT.includes(p.status);
  const isViewed = (p: ReportProposal) => !!p.lastViewedAt;
  const isWon = (p: ReportProposal) => !!p.acceptedAt || WON.includes(p.status) || p.hasBooking;
  const isBooked = (p: ReportProposal) => p.hasBooking || p.status === 'BOOKED';
  for (const p of live) {
    const st = staffRow(p.ownerUserId);
    st.quotes++;
    if (isSent(p)) st.sent++;
    if (isWon(p)) st.won++;
  }
  for (const r of byStaff.values()) r.winPct = pct(r.won, r.sent);

  const created = live.length;
  const funnel: FunnelStep[] = [
    { label: 'Quotes created', count: created },
    { label: 'Sent to the customer', count: live.filter(isSent).length },
    { label: 'Opened by the customer', count: live.filter(isViewed).length },
    { label: 'Accepted', count: live.filter(isWon).length },
    { label: 'Booked', count: live.filter(isBooked).length },
  ].map((s) => ({ ...s, pctOfCreated: pct(s.count, created) }));

  const sum = (rows: SalesRow[]) => rows.reduce((t, r) => { t.bookings += r.bookings; t.salesPaise += r.salesPaise; t.netPaise += r.netPaise; t.marginPaise += r.marginPaise; return t; }, blank('total', 'Total'));
  const monthRows = [...byMonth.values()];
  return {
    byMonth: monthRows,
    total: sum(monthRows),
    byDestination: [...byCity.values()].sort((a, b) => Number(b.salesPaise - a.salesPaise) || b.bookings - a.bookings),
    byStaff: [...byStaff.values()].filter((r) => r.quotes || r.bookings || names.has(r.userId))
      .sort((a, b) => Number(b.salesPaise - a.salesPaise) || b.won - a.won || b.quotes - a.quotes),
    funnel,
  };
}

export const REPORT_PERIODS = [3, 6, 12] as const;
export const reportMonths = (v: string | undefined) => (REPORT_PERIODS as readonly number[]).includes(Number(v)) ? Number(v) : 12;

/** Everything /reports shows, for what this actor may see. */
export async function loadAgencyReport(actor: ActorContext & { agencyId: string }, monthsBack: number) {
  const months = lastMonths(monthsBack);
  const since = new Date(`${months[0]}-01T00:00:00+05:30`);   // start of the first India month
  const scope = { agencyId: actor.agencyId, AND: [proposalScope(actor)] };
  const ownOnly = !can(actor.role, 'proposal.viewAll');
  const recentTrips = new Date(`${todayIST()}T00:00:00Z`);
  recentTrips.setUTCDate(recentTrips.getUTCDate() - 30);

  const [proposals, bookings, staff, outstanding] = await Promise.all([
    db.proposal.findMany({
      where: { ...scope, createdAt: { gte: since } },
      select: { id: true, code: true, status: true, ownerUserId: true, createdAt: true, sentAt: true, lastViewedAt: true, acceptedAt: true, bookings: { where: { status: { not: 'CANCELLED' } }, select: { id: true }, take: 1 } },
    }),
    db.booking.findMany({
      where: { agencyId: actor.agencyId, bookedAt: { gte: since }, status: { not: 'CANCELLED' }, isTest: false, proposal: proposalScope(actor) },
      select: { bookedAt: true, proposal: { select: { pricePaise: true, netCostPaise: true, markupPaise: true, ownerUserId: true, destinations: true } } },
    }),
    db.user.findMany({ where: { agencyId: actor.agencyId, ...(ownOnly ? { id: actor.userId } : {}) }, select: { id: true, name: true, email: true }, orderBy: { createdAt: 'asc' } }),
    db.proposal.findMany({
      where: { ...scope, status: { in: WON }, travelDate: { gte: recentTrips } },
      orderBy: { travelDate: 'asc' }, take: 300,
      select: { id: true, code: true, name: true, status: true, travelDate: true, pricePaise: true, paidPaise: true, lead: { select: { customerName: true } } },
    }),
  ]);

  const report = aggregateReport({
    months,
    proposals: proposals.map((p) => ({ ...p, hasBooking: p.bookings.length > 0 })),
    bookings: bookings.map((b) => ({ bookedAt: b.bookedAt, ...b.proposal, cities: tripCities(b.proposal.destinations) })),
    staff: staff.map((u) => ({ id: u.id, name: u.name ?? u.email })),
  });
  const unpaid = outstanding.filter((p) => p.paidPaise < p.pricePaise).map((p) => ({ ...p, duePaise: p.pricePaise - p.paidPaise }));
  return { ...report, months, outstanding: unpaid, outstandingPaise: unpaid.reduce((s, p) => s + p.duePaise, 0n), ownOnly };
}

/** Proposal.destinations JSON -> city names. */
function tripCities(json: string): string[] {
  try {
    const v = JSON.parse(json) as Array<{ cityName?: string; cityCode?: string }>;
    return Array.isArray(v) ? v.map((d) => d.cityName || d.cityCode || '').filter(Boolean) : [];
  } catch { return []; }
}
