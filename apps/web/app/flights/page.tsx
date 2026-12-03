import { Suspense } from 'react';
import { FlightSearchForm } from '@/components/flights/search-form';
import { FlightResults } from '@/components/flights/results';
import { searchFlights, type FlightSearchResult } from '@gg/tripjack';
import { Pill } from '@/components/ui/pill';
import Link from 'next/link';
import { ArrowLeft, RefreshCw, ArrowRight, Plane } from 'lucide-react';
import { RouteCode } from '@/components/ui/pass';
import { PageHeader } from '@/components/ui/page-header';
import { ButtonLink } from '@/components/ui/button';
import { promoSrc } from '@/lib/promos';
import { formatDateShort, addDaysIso } from '@/lib/utils';
import { todayIST } from '@/lib/format';
import { flightsEnabled } from '@/lib/flags';
import { counsellorSellPcts, searchPriceView } from '@/lib/search/sell-markups';
import { upBy } from '@/lib/itinerary/sell-view';
import { PriceViewProvider } from '@/components/search/price-view';
import type { CabinClass } from '@/lib/itinerary/types';

export const dynamic = 'force-dynamic';

type SP = { from?: string; legs?: string; children?: string; infants?: string; airline?: string; fare?: string; to?: string; date?: string; adults?: string; cabin?: string; directOnly?: string; returnTo?: string; leg?: 'outbound' | 'return'; rdate?: string };

interface PageProps {
  searchParams: Promise<SP>;
}

export const metadata = { title: 'Flights' };

const CABINS = ['ECONOMY', 'PREMIUM_ECONOMY', 'BUSINESS', 'FIRST'] as const;

export default async function FlightsPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  if (!flightsEnabled()) return <FlightsComingSoon returnTo={sp.returnTo} />;

  // Multi-city: "DEL-CDG-2027-01-10|CDG-AMS-2027-01-15". Each flight is priced on its own.
  const multiLegs = sp.returnTo ? [] : (sp.legs ?? '').split('|').map((part) => {
    const m = part.match(/^([A-Za-z]{3})-([A-Za-z]{3})-(\d{4}-\d{2}-\d{2})$/);
    return m ? { from: m[1]!.toUpperCase(), to: m[2]!.toUpperCase(), date: m[3]! } : null;
  }).filter((l): l is { from: string; to: string; date: string } => !!l).slice(0, 5);
  const isMulti = multiLegs.length > 1;
  // A past date (e.g. an old bookmarked link) is refused before any supplier call.
  const pastDate = !isMulti && !!sp.date && sp.date < todayIST();
  const hasQuery = !isMulti && !!(sp.from && sp.to && sp.date) && !pastDate;
  // The whole query: a new search (popular route, Back) remounts the form and the results.
  const searchKey = new URLSearchParams(Object.entries(sp).filter((e): e is [string, string] => typeof e[1] === 'string')).toString();

  const searchForm = (
    <FlightSearchForm key={searchKey} hero={!sp.returnTo} heroImg={promoSrc('hero-flights.jpg')} defaults={{ children: sp.children, infants: sp.infants, airline: sp.airline, fare: sp.fare, directOnly: sp.directOnly === '1', legs: isMulti ? multiLegs : undefined, from: sp.from ?? 'DEL', to: sp.to ?? 'CDG', date: sp.date ?? nextMonthIso(), adults: sp.adults ?? '1', cabin: sp.cabin ?? 'ECONOMY', rdate: sp.rdate }} returnTo={sp.returnTo} leg={sp.leg} />
  );

  return (
    <div className="pb-12">
      {/* Standalone browsing: full-bleed portal hero. Attach flow: compact card in-container. */}
      {!sp.returnTo && searchForm}

      <div className="shell pt-6 space-y-6">
        {sp.returnTo && (
          <>
            <div className="mt-4 rounded-md border border-crimson-700/30 bg-crimson-50 text-crimson-900 px-4 py-2.5 flex items-center justify-between gap-3">
              <p className="text-sm">
                <span className="font-semibold">Adding {sp.leg === 'return' ? 'return' : 'outbound'} flight to your itinerary.</span>
                <span className="text-crimson-700/80 ml-2">Pick any option below and we&apos;ll attach it and take you back.</span>
              </p>
              <Link href={`/itinerary/${sp.returnTo}/customize` as any} className="inline-flex items-center gap-1 text-xs font-semibold hover:underline">
                <ArrowLeft className="w-3.5 h-3.5" />Back without selecting
              </Link>
            </div>
            <PageHeader title="Flights" description="Fares for every traveller on the trip, taxes included." />
            {searchForm}
          </>
        )}

        {pastDate && (
          <div className="rounded-md border border-danger-500/40 bg-danger-100 text-danger-500 px-4 py-3 text-sm" role="alert">
            Pick a travel date from today onwards, then search again.
          </div>
        )}

        {!hasQuery && !isMulti && !sp.returnTo && (
          <section className="pt-6">
            <div className="flex items-end justify-between mb-4">
              <h2 className="text-[20px] font-extrabold tracking-[-0.01em] text-ink">Popular routes</h2>
              <p className="text-sm text-[rgb(var(--text-secondary))]">One click loads the fare search</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {POPULAR.map((r) => (
                <Link key={r.from + r.to} href={`/flights?${new URLSearchParams({ from: r.from, to: r.to, date: nextMonthIso(), adults: '2', cabin: 'ECONOMY' })}` as any}
                  className="group flex items-center gap-4 rounded-lg bg-surface border border-border-subtle shadow-sm px-4 py-3.5 lift">
                  <RouteCode codes={[r.from, r.to]} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-bold text-ink truncate">{r.fromName} → {r.toName}</span>
                    <span className="block text-[12px] text-[rgb(var(--text-secondary))]">2 adults · economy · in a month</span>
                  </span>
                  <ArrowRight className="w-4 h-4 text-crimson-700 transition-transform group-hover:translate-x-0.5" />
                </Link>
              ))}
            </div>
          </section>
        )}

        {(hasQuery || isMulti) && (
          <PriceViewProvider view={await searchPriceView()} trip={{ codes: isMulti ? multiLegs.map((l) => l.to) : [sp.to!.toUpperCase()], date: isMulti ? multiLegs[0]!.date : sp.date }}>
            <Suspense key={searchKey} fallback={<ResultsLoading />}>
              <FlightSearchResults sp={sp} multiLegs={multiLegs} isMulti={isMulti} searchKey={searchKey} />
            </Suspense>
          </PriceViewProvider>
        )}
      </div>
    </div>
  );
}

/** Supplier search, streamed in so the search bar answers straight away and a skeleton shows while fares load. */
async function FlightSearchResults({ sp, multiLegs, isMulti, searchKey }: { sp: SP; multiLegs: Array<{ from: string; to: string; date: string }>; isMulti: boolean; searchKey: string }) {
  // Round-trip only for standalone browsing (not when attaching a single leg).
  const isRoundTrip = !!sp.rdate && !sp.returnTo;
  // Return tickets (one fare both ways): also offered when a trip is choosing its outbound flight.
  const wantReturn = /^\d{4}-\d{2}-\d{2}$/.test(sp.rdate ?? '') && sp.rdate! >= (sp.date ?? '') && sp.leg !== 'return';
  const cabin: CabinClass = (CABINS as readonly string[]).includes(sp.cabin ?? '') ? (sp.cabin as CabinClass) : 'ECONOMY';
  const common = {
    adults: Math.min(9, Math.max(1, parseInt(sp.adults ?? '1', 10) || 1)),
    children: Math.min(9, Math.max(0, parseInt(sp.children ?? '0', 10) || 0)),
    infants: Math.min(9, Math.max(0, parseInt(sp.infants ?? '0', 10) || 0)),
    preferredAirlines: sp.airline ? [sp.airline] : undefined,
    fareType: sp.fare,
    cabin,
    directOnly: sp.directOnly === '1',
  };
  const failed = (scope: string) => (e: any) => { console.error(`[flights-search] ${scope}`, e?.message ?? e); return { error: true as const }; };
  // Counsellors get customer-level fares only (lib/itinerary/sell-view).
  const pcts = await counsellorSellPcts();
  const f = pcts ? upBy(pcts.FLIGHT) : null;
  const priced = (r: FlightSearchResult): FlightSearchResult => !f ? r : {
    ...r, offers: r.offers.map((o) => ({ ...o, fare: { ...o.fare, baseFarePaise: f(o.fare.baseFarePaise), taxesPaise: f(o.fare.taxesPaise), totalPaise: f(o.fare.totalPaise), perAdultPaise: o.fare.perAdultPaise === undefined ? undefined : f(o.fare.perAdultPaise) } })),
  };

  if (isMulti) {
    const multiResults = await Promise.all(multiLegs.map((l) => searchFlights({ legs: [{ fromIATA: l.from, toIATA: l.to, date: l.date }], ...common }).then(priced).catch(failed('multi-city leg'))));
    const anySample = multiResults.some((r) => !('error' in r) && r.source !== 'live');
    return (
      <>
        {anySample && <SampleNotice />}
        <OneWayNote />
        {multiLegs.map((l, i) => {
          const r = multiResults[i]!;
          return (
            <div key={i} className="space-y-3 pt-2">
              <h2 className="text-[18px] font-extrabold text-ink inline-flex items-center gap-3 flex-wrap">Flight {i + 1} <RouteCode codes={[l.from, l.to]} /> <span className="font-mono text-[13px] font-bold text-[rgb(var(--text-secondary))]">{formatDateShort(l.date)}</span></h2>
              {'error' in r
                ? <div className="rounded-lg bg-surface border border-border-subtle shadow-sm p-4 text-sm text-ink" role="alert"><span className="font-bold">Fares for this flight couldn&apos;t load.</span> Try again in a minute.</div>
                : <FlightResults result={r} cabin={cabin} planTrip={i === 0} />}
            </div>
          );
        })}
      </>
    );
  }

  const [results, returnResults, tickets] = await Promise.all([
    searchFlights({ legs: [{ fromIATA: sp.from!.toUpperCase(), toIATA: sp.to!.toUpperCase(), date: sp.date! }], ...common }).then(priced).catch(failed('supplier error')),
    isRoundTrip
      ? searchFlights({ legs: [{ fromIATA: sp.to!.toUpperCase(), toIATA: sp.from!.toUpperCase(), date: sp.rdate! }], ...common }).then(priced).catch(failed('return leg supplier error'))
      : Promise.resolve(null),
    wantReturn
      ? searchFlights({ legs: [{ fromIATA: sp.from!.toUpperCase(), toIATA: sp.to!.toUpperCase(), date: sp.date! }, { fromIATA: sp.to!.toUpperCase(), toIATA: sp.from!.toUpperCase(), date: sp.rdate! }], ...common }).then(priced).catch(failed('return ticket supplier error'))
      : Promise.resolve(null),
  ]);

  if ('error' in results) {
    return (
      <div className="rounded-lg bg-surface border border-border-subtle shadow-sm p-5 flex flex-col md:flex-row md:items-center gap-4" role="alert">
        <span className="w-11 h-11 rounded-md bg-danger-100 text-danger-500 inline-flex items-center justify-center shrink-0"><RefreshCw className="w-5 h-5" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-bold text-ink">Flight fares couldn&apos;t load</p>
          <p className="text-[13px] text-[rgb(var(--text-secondary))] mt-0.5">Try again in a minute, or adjust the route or date. Nothing was charged.</p>
        </div>
        {/* Every searched field (children, infants, airline, fare type...) is kept for the retry. */}
        <Link href={`/flights?${searchKey}` as any} className="inline-flex items-center justify-center gap-1.5 rounded-md border border-border bg-surface text-ink px-4 h-10 text-sm font-bold hover:border-border-strong hover:bg-surface-2 transition-colors shrink-0">
          <RefreshCw className="w-4 h-4" />Try again
        </Link>
      </div>
    );
  }

  const sample = results.source !== 'live' || (!!returnResults && !('error' in returnResults) && returnResults.source !== 'live');
  return (
    <>
      <div className="flex justify-end">
        <Pill variant={sample ? 'warning' : 'live'}>{sample ? 'Sample fares · not live' : 'Live fares'}</Pill>
      </div>
      {sample && <SampleNotice />}
      {tickets && !('error' in tickets) && tickets.source === 'live' && tickets.offers.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-[18px] font-extrabold text-ink">Return tickets</h2>
          <p className="text-[13px] text-[rgb(var(--text-secondary))]">One fare covers both directions.{sp.returnTo ? ' Picking one fills both flights on the trip.' : ''}</p>
          <FlightResults result={tickets} returnTo={sp.returnTo} cabin={cabin} leg="outbound" />
        </div>
      )}
      {tickets && 'error' in tickets && <p role="status" className="text-xs text-amber-700">Return tickets couldn&apos;t load. The one-way fares are below.</p>}
      {isRoundTrip && <OneWayNote />}
      <div className="space-y-3">
        {isRoundTrip && <h2 className="text-[18px] font-extrabold text-ink inline-flex items-center gap-3">Outbound <RouteCode codes={[sp.from!.toUpperCase(), sp.to!.toUpperCase()]} /><span className="font-mono text-sm font-bold text-[rgb(var(--text-secondary))] tnum">{formatDateShort(sp.date!)}</span></h2>}
        <FlightResults result={results} returnTo={sp.returnTo} cabin={cabin} leg={sp.leg} />
      </div>
      {isRoundTrip && returnResults && 'error' in returnResults && (
        <div className="rounded-lg bg-surface border border-border-subtle shadow-sm p-4 text-sm text-ink" role="alert"><span className="font-bold">Return fares couldn&apos;t load.</span> <span className="text-[rgb(var(--text-secondary))]">Try again in a minute.</span></div>
      )}
      {isRoundTrip && returnResults && !('error' in returnResults) && (
        <div className="space-y-3 pt-2">
          <h2 className="text-[18px] font-extrabold text-ink inline-flex items-center gap-3">Return <RouteCode codes={[sp.to!.toUpperCase(), sp.from!.toUpperCase()]} /><span className="font-mono text-sm font-bold text-[rgb(var(--text-secondary))] tnum">{formatDateShort(sp.rdate!)}</span></h2>
          <FlightResults result={returnResults} cabin={cabin} planTrip={false} />
        </div>
      )}
    </>
  );
}

function SampleNotice() {
  return (
    <div role="status" className="rounded-md border border-warning-500/30 bg-amber-50 text-amber-700 px-3 py-2 text-xs">
      Live fares aren&apos;t available right now. These sample fares show the layout only: they can&apos;t be quoted or added to a trip.
    </div>
  );
}

/** Round trips and multi-city are searched one flight at a time. */
function OneWayNote() {
  return <p className="text-xs text-[rgb(var(--text-secondary))]">Each flight is priced as a separate one-way fare. A ticket booked together can be cheaper.</p>;
}

function ResultsLoading() {
  return (
    <div role="status" className="space-y-3">
      <p className="text-sm text-[rgb(var(--text-secondary))]">Getting fares… this can take up to 20 seconds.</p>
      <div className="space-y-3" aria-hidden>
        {Array.from({ length: 4 }, (_, i) => <div key={i} className="h-36 rounded-lg bg-surface border border-border-subtle animate-pulse" />)}
      </div>
    </div>
  );
}

/** FLIGHTS_ENABLED is off: no search and no sample fares, just a calm note and the ways forward. */
function FlightsComingSoon({ returnTo }: { returnTo?: string }) {
  return (
    <div className="shell py-16">
      <div className="mx-auto max-w-lg text-center">
        <span className="mx-auto w-12 h-12 rounded-full bg-navy-50 text-navy-700 inline-flex items-center justify-center"><Plane className="w-6 h-6" aria-hidden /></span>
        <h1 className="mt-4 text-[26px] font-extrabold tracking-[-0.02em] text-ink">Flights are coming back soon</h1>
        <p className="mt-2 text-[14.5px] text-[rgb(var(--text-secondary))]">
          Flight search is switched off for now. Build the rest of the trip here and arrange flights with your usual airline or consolidator.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          {returnTo
            ? <ButtonLink href={`/itinerary/${returnTo}/customize` as any} className="gap-1.5"><ArrowLeft className="w-4 h-4" />Back to the trip</ButtonLink>
            : <>
                <ButtonLink href={'/itinerary/new' as any}>Build a trip</ButtonLink>
                <ButtonLink href={'/hotels' as any} variant="secondary">Search hotels</ButtonLink>
              </>}
        </div>
      </div>
    </div>
  );
}

const POPULAR = [
  { from: 'DEL', to: 'DXB', fromName: 'New Delhi', toName: 'Dubai' },
  { from: 'BOM', to: 'DXB', fromName: 'Mumbai', toName: 'Dubai' },
  { from: 'DEL', to: 'BKK', fromName: 'New Delhi', toName: 'Bangkok' },
  { from: 'DEL', to: 'SIN', fromName: 'New Delhi', toName: 'Singapore' },
  { from: 'DEL', to: 'CDG', fromName: 'New Delhi', toName: 'Paris' },
  { from: 'BOM', to: 'MLE', fromName: 'Mumbai', toName: 'Maldives' },
];

function nextMonthIso() {
  return addDaysIso(todayIST(), 30);
}
