import Link from 'next/link';
import { promoSrc, regionSrc } from '@/lib/promos';
import { Card, CardContent } from '@/components/ui/card';
import { SubmitButton } from '@/components/ui/submit-button';
import { Pill } from '@/components/ui/pill';
import { EmptyState } from '@/components/ui/empty-state';
import { WelcomeCard } from '@/components/dashboard/welcome-card';
import { PromoCarousel, type PromoBanner } from '@/components/dashboard/promo-carousel';
import { DashboardSearch } from '@/components/dashboard/dashboard-search';
import { RouteCode } from '@/components/ui/pass';
import { requireAgency } from '@/lib/auth/ctx';
import { db } from '@/lib/db/client';
import { Prisma } from '@prisma/client';
import { TEMPLATE_CARD_SELECT, parseTemplateDestinations } from '@/lib/db/templates';
import { formatDateIST, formatTripDate, hourIST, todayIST } from '@/lib/format';
import { formatINR } from '@/lib/utils';
import { followUpDueCutoff } from '@/lib/leads/form';
import { can, leadScope, proposalScope } from '@/lib/auth/permissions';
import { flightsEnabled } from '@/lib/flags';
import { anyHotelSupplierLive } from '@/lib/hotels/live';
import { getDisplayMoney } from '@/lib/money-server';
import { StatCard } from '@/components/ui/stat-card';
import { cloneAndRedirectAction } from '@/app/actions/clone-template';
import { flyerPricePaise } from '@/lib/pdf/common';
import { ArrowRight, Eye, MessageCircleQuestion, Clock, CheckCircle2, CalendarClock } from 'lucide-react';
import type { Metadata } from 'next';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Home' };

const DAY_MS = 24 * 60 * 60 * 1000;

// Only compare periods when both have activity; a 0 on either side would show
// a misleading "−100%" or "new" rather than a real trend.
function trend(curr: number, prev: number) {
  return curr > 0 && prev > 0 ? { curr, prev } : undefined;
}

const DESTINATIONS: Array<{ city: string; country: string; code: string; img: string; tint: string }> = [
  { city: 'Paris',     country: 'France',      code: 'PAR', img: 'paris.jpg',     tint: 'bg-[#1E2A4A]' },
  { city: 'Dubai',     country: 'UAE',         code: 'DXB', img: 'dubai.jpg',     tint: 'bg-[#6A4416]' },
  { city: 'Bali',      country: 'Indonesia',   code: 'DPS', img: 'bali.jpg',      tint: 'bg-[#123B2A]' },
  { city: 'Singapore', country: 'Singapore',   code: 'SIN', img: 'singapore.jpg', tint: 'bg-[#2B1B47]' },
  { city: 'Zurich',    country: 'Switzerland', code: 'ZRH', img: 'alps.jpg',      tint: 'bg-[#20364A]' },
  { city: 'Bangkok',   country: 'Thailand',    code: 'BKK', img: 'bangkok.jpg',   tint: 'bg-[#59280E]' },
];

export default async function DashboardPage() {
  const { fmt } = await getDisplayMoney();
  const actor = await requireAgency();
  const agencyId = actor.agencyId;

  const now = Date.now();
  const since30 = new Date(now - 30 * DAY_MS);
  const since60 = new Date(now - 60 * DAY_MS);
  const since48h = new Date(now - 2 * DAY_MS);
  const since24h = new Date(now - 1 * DAY_MS);
  const today = todayIST();
  const dueCut = followUpDueCutoff(today);
  const in14 = new Date(dueCut.getTime() + 14 * DAY_MS);

  // Every number is for what this person may see: owner and ops see the agency, a counsellor sees
  // their own leads and proposals (leadScope/proposalScope) and no wallet.
  const leads: Prisma.LeadWhereInput = { agencyId, AND: [leadScope(actor)] };
  const props: Prisma.ProposalWhereInput = { agencyId, AND: [proposalScope(actor)] };
  const showWallet = can(actor.role, 'wallet.view');
  // Desk items drop off once their lead is closed (Lost or Booked).
  const leadOpen: Prisma.ProposalWhereInput = { OR: [{ leadId: null }, { lead: { status: { notIn: ['LOST', 'BOOKED'] } } }] };
  const desk = {
    followUps: { ...leads, followUpAt: { lte: dueCut }, status: { notIn: ['BOOKED', 'LOST'] } } satisfies Prisma.LeadWhereInput,
    accepted: { ...props, ...leadOpen, status: 'ACCEPTED' } satisfies Prisma.ProposalWhereInput,
    newLeads: { ...leads, status: 'NEW', proposals: { none: {} }, OR: [{ followUpAt: null }, { followUpAt: { gt: dueCut } }] } satisfies Prisma.LeadWhereInput,
    viewed: { ...props, ...leadOpen, status: { in: ['VIEWED', 'SENT'] }, lastViewedAt: { gte: since30, lt: since24h } } satisfies Prisma.ProposalWhereInput,
    unopened: { ...props, ...leadOpen, status: 'SENT', lastViewedAt: null, sentAt: { gte: since30, lt: since48h } } satisfies Prisma.ProposalWhereInput,
  };
  const ATTENTION_SELECT = { id: true, code: true, name: true, createdAt: true, sentAt: true, acceptedAt: true, lastViewedAt: true, lead: { select: { customerName: true } } } as const;
  // Replaced versions repeat a quote, so they never count as new quotes.
  const created = (gte: Date, lt?: Date) => ({ gte, ...(lt && { lt }) });

  const [
    leadCount, leadPrev, propCount, propPrev, bookedCount, bookedPrev, bookedValue,
    totalProposals, sharedAny, user,
    followUps, accepted, newLeads, viewedNoResponse, sentNotViewed, deskCounts,
    departures, templates, markup,
  ] = await Promise.all([
    db.lead.count({ where: { ...leads, createdAt: created(since30) } }),
    db.lead.count({ where: { ...leads, createdAt: created(since60, since30) } }),
    db.proposal.count({ where: { ...props, status: { not: 'SUPERSEDED' }, createdAt: created(since30) } }),
    db.proposal.count({ where: { ...props, status: { not: 'SUPERSEDED' }, createdAt: created(since60, since30) } }),
    db.proposal.count({ where: { ...props, status: { in: ['ACCEPTED', 'BOOKED'] }, createdAt: created(since30) } }),
    db.proposal.count({ where: { ...props, status: { in: ['ACCEPTED', 'BOOKED'] }, createdAt: created(since60, since30) } }),
    db.proposal.aggregate({ _sum: { pricePaise: true }, where: { ...props, bookings: { some: { bookedAt: { gte: since30 }, status: { not: 'CANCELLED' }, isTest: false } } } }),
    db.proposal.count({ where: props }),
    db.proposal.count({ where: { ...props, OR: [{ sentAt: { not: null } }, { lastViewedAt: { not: null } }] } }),
    db.user.findUnique({ where: { id: actor.userId }, select: { welcomeDismissedAt: true } }),
    db.lead.findMany({ where: desk.followUps, orderBy: { followUpAt: 'asc' }, take: 4, select: { id: true, customerName: true, destinations: true, followUpAt: true } }),
    db.proposal.findMany({ where: desk.accepted, orderBy: { acceptedAt: 'desc' }, take: 4, select: ATTENTION_SELECT }),
    db.lead.findMany({ where: desk.newLeads, orderBy: { createdAt: 'desc' }, take: 4, select: { id: true, customerName: true, destinations: true, createdAt: true } }),
    db.proposal.findMany({ where: desk.viewed, orderBy: { lastViewedAt: 'desc' }, take: 4, select: ATTENTION_SELECT }),
    db.proposal.findMany({ where: desk.unopened, orderBy: { sentAt: 'desc' }, take: 4, select: ATTENTION_SELECT }),
    Promise.all([db.lead.count({ where: desk.followUps }), db.proposal.count({ where: desk.accepted }), db.lead.count({ where: desk.newLeads }), db.proposal.count({ where: desk.viewed }), db.proposal.count({ where: desk.unopened })]),
    db.booking.findMany({
      where: { agencyId, status: { not: 'CANCELLED' }, proposal: { ...proposalScope(actor), travelDate: { gte: dueCut, lte: in14 } } },
      orderBy: { proposal: { travelDate: 'asc' } }, take: 5,
      select: { id: true, isTest: true, proposal: { select: { id: true, code: true, name: true, travelDate: true, lead: { select: { customerName: true } } } } },
    }),
    db.itineraryTemplate.findMany({ where: { published: true }, orderBy: { createdAt: 'desc' }, take: 3, select: TEMPLATE_CARD_SELECT }),
    db.agency.findUnique({ where: { id: agencyId }, select: { markupPct: true, markupRulesJson: true } }),
  ]);
  const walletPaise = actor.agency?.walletPaise ?? 0n;
  const convRate = propCount > 0 ? Math.round((bookedCount / propCount) * 100) : 0;
  const attentionCount = deskCounts.reduce((a, b) => a + b, 0);
  const shownCount = followUps.length + accepted.length + newLeads.length + viewedNoResponse.length + sentNotViewed.length;
  const hotelsLive = anyHotelSupplierLive();

  const greeting = (() => {
    const h = hourIST();
    if (h < 12) return 'Good morning';
    if (h < 17) return 'Good afternoon';
    return 'Good evening';
  })();
  const firstName = (actor.name ?? actor.email).split(/[\s@]/)[0];

  // Setup checklist: agency setup, so only the owner sees it, and it goes away once every step is done.
  const steps = [
    { done: !!actor.agency?.logoUrl, title: 'Brand the customer view', body: 'Upload your logo and brand colours so every proposal shows your identity, not ours.', cta: { label: actor.agency?.logoUrl ? 'Edit branding' : 'Set up branding', href: '/settings' } },
    { done: totalProposals > 0, title: 'Build your first trip', body: 'Pick cities, hotels and activities, then save it as a proposal. Your default markup is added on top.', cta: { label: 'New trip', href: '/itinerary/new' } },
    { done: sharedAny > 0, title: 'Share a quote with a customer', body: 'Send the link by WhatsApp or email. You will see when they open it, and they can accept without logging in.', cta: { label: 'See proposals', href: '/proposals' } },
    { done: walletPaise > 0n, title: 'Recharge your wallet', body: 'Bookings are paid from your wallet, so add money before you book.', cta: { label: 'Recharge', href: '/statement' } },
  ];
  const showWelcome = actor.role === 'AGENCY_OWNER' && !user?.welcomeDismissedAt && steps.some((st) => !st.done);

  const banners: PromoBanner[] = [
    {
      key: 'ai',
      title: 'Type a few cities.',
      titleAccent: 'Get a trip.',
      body: 'Destinations in, a day-by-day plan out, with hotels, transfers and activities loaded straight into the builder.',
      cta: { label: 'Plan a trip with AI', href: '/itinerary/ai' },
      cta2: { label: 'Browse packages', href: '/suggested' },
      img: promoSrc('banner-ai.jpg'),
      tint: 'bg-crimson-900',
      ghost: 'magic',
    },
    {
      key: 'sea',
      title: 'Bali & Thailand,',
      titleAccent: 'ready to package.',
      body: 'Beach resorts, private transfers and day tours you can put together into one trip for your customers.',
      cta: { label: 'Explore packages', href: '/suggested?region=SE_ASIA' },
      ...(hotelsLive ? { cta2: { label: 'Search hotels', href: '/hotels?city=DPS' } } : {}),
      img: promoSrc('banner-sea.jpg'),
      tint: 'bg-[#0A4436]',
      ghost: 'islands',
    },
    {
      key: 'brand',
      title: 'Proposals that look like',
      titleAccent: 'your company.',
      body: 'Every PDF and share page carries your logo and colours, and customers can accept online.',
      cta: actor.role === 'AGENCY_OWNER' ? { label: 'Set up branding', href: '/settings' } : { label: 'Marketing flyers', href: '/marketing' },
      ...(actor.role === 'AGENCY_OWNER' ? { cta2: { label: 'Marketing flyers', href: '/marketing' } } : {}),
      img: promoSrc('banner-brand.jpg'),
      tint: 'bg-[#131C33]',
      ghost: 'brand',
    },
  ];

  const welcome = showWelcome && <WelcomeCard firstName={firstName} steps={steps} />;

  return (
    <div>
      <h1 className="sr-only">Home</h1>
      <div className="shell pt-6 lg:pt-7">
        {/* ── Shop window + the pass ── */}
        <PromoCarousel banners={banners} />
      </div>
      <DashboardSearch flightsOn={flightsEnabled()} defaultTab={hotelsLive ? 'hotels' : 'ai'} />

      <div className="shell py-10 lg:py-12 space-y-12">
        {welcome}

        {/* ── Ready to sell + your desk ── */}
        <section className="grid gap-5 items-start lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_320px]">
          <div className="lg:col-span-3 min-w-0">
            <div className="flex items-end justify-between mb-4">
              <h2 className="text-[20px] font-extrabold tracking-[-0.01em] text-ink">Ready to sell</h2>
              <Link href="/suggested" className="hit-area text-sm text-crimson-700 hover:underline font-bold inline-flex items-center gap-1">All packages <ArrowRight className="w-3.5 h-3.5" aria-hidden /></Link>
            </div>
            <div className="grid gap-5 md:grid-cols-3 min-w-0">
              {templates.map((t) => {
                const dests = parseTemplateDestinations(t.destinations);
                const codes = dests.map((d) => d.cityCode).filter((c): c is string => !!c);
                const src = t.hero ?? regionSrc(t.region);
                return (
                  <article key={t.id} className="group flex flex-col min-w-0 rounded-lg bg-surface border border-border-subtle shadow-sm overflow-hidden lift">
                    <div className="relative h-[150px] bg-navy-900">
                      {src && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={src} alt="" loading="lazy" decoding="async" className="absolute inset-0 w-full h-full object-cover" />
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent" />
                      {codes.length > 0 && <div className="absolute left-3 bottom-3"><RouteCode codes={codes} /></div>}
                    </div>
                    <div className="px-4 pt-3.5 pb-3">
                      <h3 className="text-[16px] font-bold tracking-[-0.01em] text-ink group-hover:text-crimson-700 transition-colors truncate">{t.title}</h3>
                      <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2.5 min-w-0">
                        <div><div className="label">Nights</div><div className="mt-1 font-mono font-bold text-[14px] tnum">{t.totalNights}</div></div>
                        <div><div className="label">Cities</div><div className="mt-1 font-mono font-bold text-[14px] tnum">{dests.length}</div></div>
                        <div><div className="label">Style</div><div className="mt-1 font-bold text-[13px] truncate">{t.category.charAt(0) + t.category.slice(1).toLowerCase()}</div></div>
                        <div><div className="label">Region</div><div className="mt-1 font-bold text-[13px] truncate">{REGION_LABEL[t.region] ?? t.region}</div></div>
                      </div>
                    </div>
                    <div className="mt-auto">
                      <div className="perf-x mx-4" />
                      <div className="bg-surface-2 px-4 py-3 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="label">From, per adult</div>
                          <div className="mt-0.5 money text-[19px] text-ink truncate">{fmt(flyerPricePaise(t.startingPricePaise, markup ?? {}, codes))}</div>
                        </div>
                        <form action={cloneAndRedirectAction.bind(null, t.id)} className="shrink-0">
                          <SubmitButton size="sm" variant="secondary" pendingLabel="Building trip…">Use this package</SubmitButton>
                        </form>
                      </div>
                    </div>
                  </article>
                );
              })}
              {templates.length === 0 && (
                <div className="md:col-span-3"><EmptyState dense title="No packages published yet" body="Suggested itineraries appear here once the platform team publishes them." /></div>
              )}
            </div>
          </div>

          <aside className="lg:mt-[44px] min-w-0">
            <Card className="h-full">
              <CardContent className="pt-4">
                <div className="flex items-baseline justify-between">
                  <h2 className="text-[15px] font-extrabold text-ink inline-flex items-center gap-2">On your desk {attentionCount > 0 && <Pill variant="live">{attentionCount}</Pill>}</h2>
                  <span className="text-[12px] text-[rgb(var(--text-tertiary))]">{greeting}, {firstName}</span>
                </div>
                {attentionCount === 0 ? (
                  <EmptyState dense icon={<CheckCircle2 className="w-6 h-6 text-success-500" />} title="Inbox zero" body="No follow-ups due and nothing waiting on you. Start a new trip or use a package." />
                ) : (
                  <ul className="mt-3 -mx-1">
                    {followUps.map((l) => (
                      <DeskItem key={'f' + l.id} href={`/leads/${l.id}`} icon={<CalendarClock className="w-4 h-4" />} name={l.customerName}
                        sub={<>Follow up <span className="font-mono">{l.followUpAt && l.followUpAt < dueCut ? `was due ${formatTripDate(l.followUpAt)}` : 'today'}</span></>}
                        pill={<Pill variant="live">Follow up</Pill>} />
                    ))}
                    {accepted.map((p) => (
                      <DeskItem key={'a' + p.id} href={`/itinerary/${p.id}/customize`} icon={<CheckCircle2 className="w-4 h-4" />} name={p.lead?.customerName ?? p.name}
                        sub={<>Accepted <span className="font-mono">{relTime(p.acceptedAt ?? p.createdAt)}</span>{can(actor.role, 'booking.create') ? ' · book it' : ' · ask ops to book'}</>}
                        pill={<Pill variant="success">Accepted</Pill>} />
                    ))}
                    {newLeads.map((l) => (
                      <DeskItem key={'l' + l.id} href={`/leads/${l.id}`} icon={<MessageCircleQuestion className="w-4 h-4" />} name={l.customerName}
                        sub={<><span className="font-mono">{relTime(l.createdAt)}</span>{l.destinations && l.destinations !== 'Unspecified' ? ` · ${l.destinations}` : ''}</>}
                        pill={<Pill variant="live">New</Pill>} />
                    ))}
                    {viewedNoResponse.map((p) => (
                      <DeskItem key={'v' + p.id} href={`/itinerary/${p.id}/customize`} icon={<Eye className="w-4 h-4" />} name={p.lead?.customerName ?? p.name}
                        sub={<>Viewed <span className="font-mono">{relTime(p.lastViewedAt!)}</span>, no reply yet</>}
                        pill={<Pill variant="warning">Viewed</Pill>} />
                    ))}
                    {sentNotViewed.map((p) => (
                      <DeskItem key={'s' + p.id} href={`/itinerary/${p.id}/customize`} icon={<Clock className="w-4 h-4" />} name={p.lead?.customerName ?? p.name}
                        sub={<>Sent <span className="font-mono">{relTime(p.sentAt ?? p.createdAt)}</span>, not opened</>}
                        pill={<Pill>Sent</Pill>} />
                    ))}
                  </ul>
                )}
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
                  {deskCounts[0] > 0 && <Link href={'/leads?due=1' as any} className="hit-area inline-flex items-center gap-1 text-[13px] font-bold text-crimson-700 hover:underline">Follow-ups due ({deskCounts[0]}) <ArrowRight className="w-3.5 h-3.5" aria-hidden /></Link>}
                  <Link href="/leads" className="hit-area inline-flex items-center gap-1 text-[13px] font-bold text-crimson-700 hover:underline">All leads <ArrowRight className="w-3.5 h-3.5" aria-hidden /></Link>
                </div>
                {attentionCount > shownCount && <p className="mt-1 text-[12px] text-[rgb(var(--text-tertiary))]">Showing {shownCount} of {attentionCount}.</p>}
              </CardContent>
            </Card>
          </aside>
        </section>

        {/* ── Departing soon ── */}
        {departures.length > 0 && (
          <section>
            <div className="flex items-end justify-between mb-4">
              <h2 className="text-[20px] font-extrabold tracking-[-0.01em] text-ink">Departing in the next 14 days</h2>
              <Link href="/bookings" className="hit-area text-sm text-crimson-700 hover:underline font-bold inline-flex items-center gap-1">Bookings <ArrowRight className="w-3.5 h-3.5" aria-hidden /></Link>
            </div>
            <Card><CardContent className="pt-2">
              <ul className="divide-y divide-border-subtle">
                {departures.map((b) => (
                  <li key={b.id}>
                    <Link href={`/itinerary/${b.proposal.id}/customize` as any} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3 hover:bg-surface-2 rounded-md px-1 transition-colors">
                      <span className="font-mono text-[13px] font-bold text-ink w-[110px] shrink-0 tnum">{formatTripDate(b.proposal.travelDate)}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[14px] font-bold text-ink truncate">{b.proposal.lead?.customerName ?? b.proposal.name}</span>
                        <span className="block text-[12.5px] text-[rgb(var(--text-secondary))] truncate">{b.proposal.code} · {b.proposal.name}</span>
                      </span>
                      {b.isTest && <Pill variant="warning">Test booking</Pill>}
                    </Link>
                  </li>
                ))}
              </ul>
            </CardContent></Card>
          </section>
        )}

        {/* ── Where next (hotel searches, only when a hotel supplier is live) ── */}
        {hotelsLive && (
          <section>
            <div className="flex items-end justify-between mb-4">
              <h2 className="text-[20px] font-extrabold tracking-[-0.01em] text-ink">Where next</h2>
              <Link href="/hotels" className="hit-area text-sm text-crimson-700 hover:underline font-bold inline-flex items-center gap-1">Search hotels <ArrowRight className="w-3.5 h-3.5" aria-hidden /></Link>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
              {DESTINATIONS.map((d) => {
                const src = promoSrc(d.img);
                return (
                  <Link key={d.code} href={`/hotels?city=${d.code}` as any} className={`relative aspect-[4/5] rounded-lg overflow-hidden group ${d.tint} lift`}>
                    {src && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={src} alt="" loading="lazy" decoding="async" className="absolute inset-0 w-full h-full object-cover group-hover:scale-[1.04] transition-transform duration-300 ease-out" />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/5 to-transparent" />
                    <div className="absolute top-3 left-3"><RouteCode codes={[d.code]} light /></div>
                    <div className="absolute bottom-0 left-0 right-0 p-3 text-white">
                      <p className="font-extrabold text-[17px] leading-tight tracking-[-0.01em]">{d.city}</p>
                      <p className="text-[12px] text-white/75">{d.country}</p>
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>
        )}

        {/* ── Last 30 days ── */}
        <section>
          <div className="flex items-end justify-between gap-4 mb-4">
            <h2 className="text-[20px] font-extrabold tracking-[-0.01em] text-ink">{actor.role === 'COUNSELLOR' ? 'Your last 30 days' : 'Last 30 days'}</h2>
            <div className="flex items-center gap-4">
              <Link href={'/reports' as any} className="hit-area text-sm text-crimson-700 hover:underline font-bold inline-flex items-center gap-1">Reports <ArrowRight className="w-3.5 h-3.5" aria-hidden /></Link>
              {showWallet && <Link href="/statement" className="hit-area text-sm text-crimson-700 hover:underline font-bold inline-flex items-center gap-1">Statement <ArrowRight className="w-3.5 h-3.5" aria-hidden /></Link>}
            </div>
          </div>
          <div className={`grid gap-4 grid-cols-2 ${showWallet ? 'lg:grid-cols-5' : 'lg:grid-cols-4'}`}>
            <StatCard label="Leads"     value={String(leadCount)}   delta={trend(leadCount, leadPrev)}     sub="new enquiries" />
            <StatCard label="Proposals" value={String(propCount)}   delta={trend(propCount, propPrev)}     sub="quotes created" />
            <StatCard label="Converted" value={String(bookedCount)} delta={trend(bookedCount, bookedPrev)} sub={propCount ? `${convRate}% of those quotes accepted` : 'quotes accepted'} />
            <StatCard label="Booked value" value={fmt(bookedValue._sum.pricePaise ?? 0n)} sub="customer price of trips booked" money />
            {/* The wallet is kept in rupees whatever the selling currency. */}
            {showWallet && <StatCard label="Wallet" value={formatINR(walletPaise)} sub="recharge for instant bookings" money />}
          </div>
        </section>
      </div>
    </div>
  );
}

function DeskItem({ href, icon, name, sub, pill }: { href: string; icon: React.ReactNode; name: string; sub: React.ReactNode; pill: React.ReactNode }) {
  return (
    <li className="border-t border-dashed border-border-subtle first:border-0">
      <Link href={href as any} className="flex items-center gap-3 px-1 py-2.5 rounded-md hover:bg-surface-2 transition-colors">
        <span aria-hidden className="w-5 inline-flex justify-center flex-shrink-0 text-[rgb(var(--text-tertiary))]">{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-[13.5px] font-bold text-ink truncate">{name}</span>
          <span className="block text-[12px] text-[rgb(var(--text-secondary))] truncate tnum">{sub}</span>
        </span>
        {pill}
      </Link>
    </li>
  );
}

const REGION_LABEL: Record<string, string> = {
  EUROPE: 'Europe', SE_ASIA: 'SE Asia', MIDDLE_EAST: 'Middle East', INDIAN_SUB: 'Indian Sub', OCEANIA: 'Oceania', AFRICA: 'Africa', AMERICAS: 'Americas',
};

function relTime(d: Date) {
  const diff = Date.now() - d.getTime();
  const mins = Math.round(diff / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.round(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return formatDateIST(d);
}
