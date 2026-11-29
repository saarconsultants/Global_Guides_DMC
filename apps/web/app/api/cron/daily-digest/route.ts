// Morning follow-up digest (Vercel cron, GET with "Authorization: Bearer <CRON_SECRET>").
// Each staff member gets one email listing their follow-ups due today or overdue, plus one bell entry.
// Safe to call twice on the same day: each person is sent at most once per India date.
import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { db } from '@/lib/db/client';
import { claimOnce } from '@/lib/db/idempotency';
import { emitNotification } from '@/lib/db/notifications';
import { notifyStaff } from '@/lib/email/notify';
import { formatTripDate, todayIST } from '@/lib/format';
import { followUpDueCutoff } from '@/lib/leads/form';
import { groupDueLeads } from '@/lib/leads/digest';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const MAX_ITEMS = 50;

function authorised(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;   // no secret configured = the digest is off
  const got = Buffer.from(req.headers.get('authorization') ?? '');
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

export async function GET(req: Request) {
  if (!authorised(req)) return NextResponse.json({ ok: false, error: 'Unauthorised' }, { status: 401 });

  const today = todayIST();
  const leads = await db.lead.findMany({
    where: { followUpAt: { lte: followUpDueCutoff(today) }, status: { notIn: ['BOOKED', 'LOST'] }, agency: { status: { not: 'SUSPENDED' } } },   // same rule as sign-in (getActor)
    select: { id: true, agencyId: true, customerName: true, followUpAt: true, assigneeId: true, createdById: true },
    orderBy: { followUpAt: 'asc' },
    take: 20_000,
  });
  if (!leads.length) return NextResponse.json({ ok: true, date: today, people: 0, leads: 0 });

  const agencyIds = [...new Set(leads.map((l) => l.agencyId))];
  const users = await db.user.findMany({ where: { agencyId: { in: agencyIds } }, select: { id: true, name: true, role: true, agencyId: true } });
  const owners = new Map<string, string[]>();
  for (const u of users) if (u.role === 'AGENCY_OWNER' && u.agencyId) owners.set(u.agencyId, [...(owners.get(u.agencyId) ?? []), u.id]);
  const names = new Map(users.map((u) => [u.id, u.name] as const));
  const groups = groupDueLeads(leads.map((l) => ({ ...l, followUpAt: l.followUpAt! })), owners, new Set(users.map((u) => u.id)));

  let sent = 0;
  for (const g of groups) {
    if (!(await claimOnce(db, `digest:${today}:${g.userId}`))) continue;   // already sent today
    const items = g.leads.slice(0, MAX_ITEMS).map((l) => ({
      customerName: l.customerName,
      due: l.followUpAt.toISOString().slice(0, 10) === today ? 'today' : formatTripDate(l.followUpAt),
      href: `/leads/${l.id}`,
    }));
    const n = g.leads.length;
    await emitNotification({ agencyId: g.agencyId, userId: g.userId, kind: 'LEAD_FOLLOWUP', title: `${n} follow-up${n === 1 ? '' : 's'} due today`, body: items.slice(0, 3).map((i) => i.customerName).join(', ') + (n > 3 ? ` and ${n - 3} more` : ''), href: '/leads?due=1' });
    await notifyStaff({ agencyId: g.agencyId, userId: g.userId, template: 'followup_digest', data: { name: names.get(g.userId) ?? undefined, items, href: '/leads?due=1' } });
    sent++;
  }
  return NextResponse.json({ ok: true, date: today, people: sent, leads: leads.length });
}
