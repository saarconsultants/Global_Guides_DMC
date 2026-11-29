import { Suspense } from 'react';
import { CITY_BANK } from '@/lib/itinerary/mock-inventory';
import { searchAllActivities } from '@/lib/activities/search';
import { ActivitySearchForm } from '@/components/activities/search-form';
import { Card, CardContent } from '@/components/ui/card';
import { Pill } from '@/components/ui/pill';
import { EmptyState } from '@/components/ui/empty-state';
import { ActivitiesBrowser } from '@/components/activities/activities-browser';
import { Sparkles } from 'lucide-react';
import type { Activity } from '@/lib/itinerary/types';
import { HeroBand } from '@/components/ui/hero-search';
import { promoSrc } from '@/lib/promos';
import { RouteCode } from '@/components/ui/pass';
import Link from 'next/link';
import { formatDateShort, addDaysIso } from '@/lib/utils';
import { todayIST } from '@/lib/format';
import { oneRoomOcc } from '@/lib/hotels/occupancy';
import { counsellorSellPcts, searchPriceView } from '@/lib/search/sell-markups';
import { scaleActivity, upBy } from '@/lib/itinerary/sell-view';
import { PriceViewProvider } from '@/components/search/price-view';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

interface PageProps {
  searchParams: Promise<{ city?: string; from?: string; adults?: string; children?: string; name?: string; country?: string }>;
}

export const metadata = { title: 'Activities' };

export default async function ActivitiesPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const city = (sp.city ?? 'PAR').toUpperCase();
  // The live supplier prices activities without a date; the date is checked when an activity is opened.
  const from = /^\d{4}-\d{2}-\d{2}$/.test(sp.from ?? '') ? sp.from! : nextWeekIso();
  // Same limits as the search form, so an odd address can't show one party and price another.
  const adults = String(Math.min(12, Math.max(1, parseInt(sp.adults ?? '2', 10) || 2)));
  const children = String(Math.min(6, Math.max(0, parseInt(sp.children ?? '0', 10) || 0)));
  const party = { adults, ...(children !== '0' ? { children } : {}) };
  const hasQuery = !!sp.city;
  return (
    <div className="pb-12">
      <HeroBand
        title="Experiences they'll remember."
        subtitle="Live tours, tickets and day trips. Browse to quote, then add them inside any itinerary."
        img={promoSrc('hero-activities.jpg')}
      />
      <ActivitySearchForm defaults={{ city, from, adults, children, cityName: sp.name, country: sp.country }} />

      <div className="shell pt-6 relative space-y-6">

      {!hasQuery && (
        <section>
          <div className="mb-4">
            <h2 className="text-[20px] font-extrabold tracking-[-0.01em] text-ink">Where next?</h2>
            <p className="mt-1 text-sm text-[rgb(var(--text-secondary))]">Pick a city to see its tours, tickets and day trips</p>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
            {PHOTO_CITIES.map((d) => {
              const src = promoSrc(d.img);
              return (
                <Link key={d.code} href={`/activities?${new URLSearchParams({ city: d.code, from, ...party })}` as any} className="relative aspect-[4/5] rounded-lg overflow-hidden group bg-navy-900 lift">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {src && <img src={src} alt="" loading="lazy" decoding="async" className="absolute inset-0 w-full h-full object-cover group-hover:scale-[1.04] transition-transform duration-300 ease-out" />}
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
          {MORE_CITIES.length > 0 && <p className="label mt-6 mb-2.5">More cities</p>}
          <div className="flex flex-wrap gap-2">
            {MORE_CITIES.map((c) => (
              <Link key={c} href={`/activities?${new URLSearchParams({ city: c, from, ...party })}` as any} className="inline-flex items-center gap-2 h-10 pl-2 pr-4 rounded-md bg-surface border border-border-subtle shadow-sm hover:border-border-strong transition-colors">
                <span className="font-mono text-[11.5px] font-bold bg-ink text-white rounded-[5px] px-1.5 py-0.5">{c}</span>
                <span className="text-[14px] font-bold text-ink">{CITY_BANK[c]?.name ?? c}</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {hasQuery && (
        <Suspense key={`${city}|${from}|${adults}|${children}`} fallback={<ResultsLoading />}>
          <ActivityResults city={city} from={from} adults={adults} children={children} name={sp.name} />
        </Suspense>
      )}
      </div>
    </div>
  );
}

/** Supplier search, streamed in so the page and search bar appear straight away. */
async function ActivityResults({ city, from, adults, children, name }: { city: string; from: string; adults: string; children: string; name?: string }) {
  const nAdults = parseInt(adults, 10) || 2, nChildren = parseInt(children, 10) || 0;
  const res = await searchAllActivities({ cityCode: city, fromDate: from, toDate: from, adults: nAdults, children: nChildren, includeListOnly: true });
  const { source, warning, counts } = res;
  // Counsellors get customer-level prices only (lib/itinerary/sell-view).
  const pcts = await counsellorSellPcts();
  const activities = pcts ? res.activities.map((a) => scaleActivity(a, upBy(pcts.ACTIVITY))) : res.activities;
  const cityName = name ?? res.cityName;
  const partial = !!res.partial;
  const liveCount = counts.hotelbeds + counts.leamigo;
  const unconfirmed = activities.filter((a) => a.listOnly && !a.listOnly.checked).length;
  const liveLabel = counts.listOnly > 0
    ? `${activities.length} activities · ${liveCount ? `${liveCount} bookable now` : 'none bookable yet'}`
    : `${liveCount} with live prices`;
  const badge =
    source === 'live' ? { variant: 'live' as const, label: liveLabel }
    : source === 'unsupported-city' ? { variant: 'warning' as const, label: `Sample prices — live rates aren't available for ${cityName}` }
    : { variant: 'warning' as const, label: 'Sample prices — live rates unavailable right now' };

  return (
    <>
      {warning && source !== 'live' && (
        <div role="status" className="rounded-md border border-warning-500/30 bg-amber-50 text-amber-700 px-3 py-2 text-xs">{warning} Showing sample activities for now — they can&apos;t be booked.</div>
      )}

        <>
          <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3 text-sm text-[rgb(var(--text-secondary))]">
            <p className="min-w-0">Activities in <span className="font-bold text-ink">{cityName}</span> · availability checked for <span className="font-mono font-bold text-ink tnum whitespace-nowrap">{formatDateShort(from)}</span> when you open one</p>
            <Pill variant={badge.variant} className="max-w-full whitespace-normal text-left leading-tight">{badge.label}</Pill>
          </div>
          {counts.listOnly > 0 && (
            <p role="status" className="text-xs text-[rgb(var(--text-secondary))]">
              {unconfirmed > 0 && <>{unconfirmed} {unconfirmed === 1 ? 'isn\u2019t' : 'aren\u2019t'} confirmed yet: open one to check it with the supplier. </>}
              {counts.listOnly - unconfirmed > 0 && <>{counts.listOnly - unconfirmed} {counts.listOnly - unconfirmed === 1 ? 'has' : 'have'} no bookable option right now. </>}
              These show the listed starting price.
            </p>
          )}
          {partial && counts.listOnly === 0 && <p role="status" className="text-xs text-[rgb(var(--text-secondary))]">Some activities couldn&apos;t be loaded just now. Search again in a minute.</p>}
          {activities.length === 0 ? (
            <Card><CardContent className="py-12"><EmptyState dense icon={<Sparkles className="w-7 h-7" />} title="No activities found" body="Try a different city." /></CardContent></Card>
          ) : (
            <PriceViewProvider view={await searchPriceView()}>
              <ActivitiesBrowser activities={activities} cityName={cityName} cityCode={city} travellers={nAdults} childCount={nChildren} date={from} />
            </PriceViewProvider>
          )}
          <p className="text-xs text-[rgb(var(--text-tertiary))] text-center pt-2">
            To add an activity to a customer trip, use <span className="font-bold">Add activity</span> on any day in the builder.
            {!city.startsWith('LM-') && <> <Link href={`/itinerary/new?${new URLSearchParams({ dest: city, date: from, adults, ...(nChildren > 0 && oneRoomOcc(nAdults, nChildren) ? { occ: oneRoomOcc(nAdults, nChildren)! } : {}) })}` as any} className="font-bold text-crimson-700 hover:underline">Plan a trip to {cityName}</Link></>}
          </p>
        </>
    </>
  );
}

function ResultsLoading() {
  return (
    <div role="status" className="space-y-4">
      <p className="text-sm text-[rgb(var(--text-secondary))]">Getting live prices… The first search for a big city can take up to 40 seconds. Searches are kept for a few minutes after that.</p>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-hidden>
        {Array.from({ length: 6 }, (_, i) => <div key={i} className="h-72 rounded-lg bg-surface border border-border-subtle animate-pulse" />)}
      </div>
    </div>
  );
}

const PHOTO_CITIES = [
  { city: 'Paris', country: 'France', code: 'PAR', img: 'paris.jpg' },
  { city: 'Dubai', country: 'UAE', code: 'DXB', img: 'dubai.jpg' },
  { city: 'Bali', country: 'Indonesia', code: 'DPS', img: 'bali.jpg' },
  { city: 'Singapore', country: 'Singapore', code: 'SIN', img: 'singapore.jpg' },
  { city: 'Zurich', country: 'Switzerland', code: 'ZRH', img: 'alps.jpg' },
  { city: 'Bangkok', country: 'Thailand', code: 'BKK', img: 'bangkok.jpg' },
];
const MORE_CITIES = ['ROM', 'LON', 'AMS', 'ISL'].filter((c) => !!CITY_BANK[c]);

function nextWeekIso(offset = 0) {
  return addDaysIso(todayIST(), 7 + offset);
}
