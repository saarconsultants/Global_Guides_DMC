import { decodeRooms, encodeRooms } from '@/lib/hotels/occupancy';
import type { Room } from '@/lib/itinerary/types';
import { HotelSearchForm } from '@/components/hotels/search-form';
import { HotelResults } from '@/components/hotels/results';
import { Suspense } from 'react';
import { hotelsForCity, cityInfo } from '@/lib/itinerary/mock-inventory';
import { BEST_BOARD } from '@/lib/hotels/unifystays';
import { Pill } from '@/components/ui/pill';
import { searchLiveHotels, anyHotelSupplierLive } from '@/lib/hotels/live';
import { isLiveHotelId } from '@/lib/hotels/supplier';
import { captureException } from '@/lib/observability';
import type { Hotel } from '@/lib/itinerary/types';
import { promoSrc } from '@/lib/promos';
import Link from 'next/link';
import { RouteCode } from '@/components/ui/pass';
import { formatDateRange } from '@/lib/utils';

export const dynamic = 'force-dynamic';

interface PageProps {
  searchParams: Promise<{ city?: string; checkin?: string; checkout?: string; adults?: string; rooms?: string; children?: string; occ?: string; nationality?: string; residence?: string; star?: string; board?: string; refundable?: string; sort?: string }>;
}

export default async function HotelsPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const city = (sp.city ?? 'PAR').toUpperCase();
  const checkin = sp.checkin ?? nextWeekIso();
  const checkout = sp.checkout ?? nextWeekIso(3);
  // Room-by-room guests; the older flat params still work for saved links.
  const legacyRooms = Math.max(1, Math.min(4, parseInt(sp.rooms ?? '1', 10) || 1));
  const legacyChildren = Math.max(0, Math.min(3, parseInt(sp.children ?? '0', 10) || 0));
  const occupancy: Room[] = decodeRooms(sp.occ) ?? Array.from({ length: legacyRooms }, () => ({
    adults: parseInt(sp.adults ?? '2', 10) || 2, children: legacyChildren, childAges: Array.from({ length: legacyChildren }, () => 8),
  }));
  const residence = sp.residence ?? 'IN';
  const hasQuery = !!sp.city;

  const cityName = cityInfo(city).name;
  const nights = Math.max(1, Math.round((new Date(checkout).getTime() - new Date(checkin).getTime()) / 86_400_000));
  // Guard invalid date ranges before asking a supplier (they reject checkout ≤ checkin).
  const dateInvalid = hasQuery && new Date(checkout) <= new Date(checkin);
  // The whole query: a new search (tile, Back, filter) remounts the form and results with fresh state.
  const searchKey = new URLSearchParams(Object.entries(sp).filter((e): e is [string, string] => typeof e[1] === 'string')).toString();

  return (
    <div className="pb-12">
      <HotelSearchForm key={searchKey} heroImg={promoSrc('hero-hotels.jpg')} defaults={{ city, checkin, checkout, rooms: occupancy, nationality: sp.nationality, residence, star: sp.star, board: sp.board, refundable: sp.refundable, sort: sp.sort }} />

      <div className="shell pt-6 space-y-6">
        {dateInvalid && (
          <div className="rounded-md border border-danger-500/40 bg-danger-100 text-danger-500 px-4 py-3 text-sm" role="alert">
            Check-out must be after check-in. Please adjust the dates and search again.
          </div>
        )}

        {!hasQuery && (
          <section>
            <div className="mb-4">
              <h2 className="text-[20px] font-extrabold tracking-[-0.01em] text-ink">Where are they staying?</h2>
              <p className="mt-1 text-sm text-[rgb(var(--text-secondary))]">Pick a city to see hotels for your dates and guests.</p>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
              {HOTEL_CITIES.map((d) => {
                const src = promoSrc(d.img);
                return (
                  <Link key={d.code} href={`/hotels?${new URLSearchParams({ city: d.code, checkin, checkout, occ: encodeRooms(occupancy) })}` as any} className="relative aspect-[4/5] rounded-lg overflow-hidden group bg-navy-900 lift">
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
          </section>
        )}

        {hasQuery && !dateInvalid && (
          <Suspense key={searchKey} fallback={<ResultsLoading cityName={cityName} />}>
            <HotelSearchResults city={city} cityName={cityName} checkin={checkin} checkout={checkout} nights={nights} occupancy={occupancy} residence={residence} sp={sp} />
          </Suspense>
        )}
      </div>
    </div>
  );
}

type SearchParams = Awaited<PageProps['searchParams']>;

/** Supplier search, streamed in so the search bar answers straight away and a skeleton shows while rates load. */
async function HotelSearchResults({ city, cityName, checkin, checkout, nights, occupancy, residence, sp }: {
  city: string; cityName: string; checkin: string; checkout: string; nights: number; occupancy: Room[]; residence: string; sp: SearchParams;
}) {
  const adults = String(occupancy.reduce((sum, r) => sum + r.adults, 0));
  let hotels: Hotel[] = [];
  // live: supplier rates · none: suppliers answered with nothing · failed: a supplier errored · offline: no supplier connected
  let state: 'live' | 'none' | 'failed' | 'offline' = 'offline';

  if (anyHotelSupplierLive()) {
    try {
      const res = await searchLiveHotels({ cityCode: city, checkIn: checkin, checkOut: checkout, rooms: occupancy, market: residence, nationality: sp.nationality ?? residence, includeUnpriced: true });
      // Live or sample, never both. A normal "no hotels" answer is shown as such, not as an outage.
      if (res.source === 'live') { state = 'live'; hotels = res.hotels; }
      else if (res.failed) { state = 'failed'; hotels = hotelsForCity(city); }
      else state = 'none';
    } catch (e: any) {
      console.error('[hotels-search] supplier error', e);
      void captureException(e, { scope: 'hotels-search', city, checkin, checkout });
      state = 'failed';
      hotels = hotelsForCity(city);
    }
  } else {
    hotels = hotelsForCity(city);
  }

  // ── Apply filters + sort (client-chosen, applied server-side) ──
  const totalBeforeFilter = hotels.length;
  if (sp.star) {
    if (sp.star === '4plus') hotels = hotels.filter((h) => h.stars >= 4);
    else { const s = parseInt(sp.star, 10); if (s) hotels = hotels.filter((h) => h.stars === s); }
  }
  // Hotels whose board is only known once rooms are opened stay visible: their card says "Best available rate".
  if (sp.board) hotels = hotels.filter((h) => h.mealPlan === sp.board || h.mealPlan === BEST_BOARD);
  if (sp.refundable === '1') hotels = hotels.filter((h) => h.refundable);
  const sort = sp.sort ?? 'price-asc';
  hotels = [...hotels].sort((a, b) => {
    if (!!a.needsPriceCheck !== !!b.needsPriceCheck) return a.needsPriceCheck ? 1 : -1;   // unpriced always last
    if (sort === 'price-desc')  return b.pricePerNightPaise - a.pricePerNightPaise;
    if (sort === 'stars-desc')  return b.stars - a.stars || a.pricePerNightPaise - b.pricePerNightPaise;
    return a.pricePerNightPaise - b.pricePerNightPaise; // price-asc default
  });
  const filteredOut = totalBeforeFilter - hotels.length;

  const liveCount = hotels.filter((h) => isLiveHotelId(h.id) && !h.needsPriceCheck).length;
  const checkCount = hotels.filter((h) => h.needsPriceCheck).length;
  const badge =
    state === 'live' ? { variant: 'live' as const, label: `${liveCount} with live prices${checkCount ? ` · ${checkCount} to check` : ''}` }
    : state === 'none' ? { variant: 'neutral' as const, label: 'No live availability' }
    : { variant: 'warning' as const, label: 'Sample prices · not live rates' };

  return (
    <>
      {state === 'failed' && (
        <div role="status" className="rounded-md border border-warning-500/30 bg-amber-50 text-amber-700 px-3 py-2 text-xs">
          Live prices couldn&apos;t load. Try again in a minute. {hotels.length ? 'Showing sample prices for now: check the live price before quoting.' : ''}
        </div>
      )}
      {state === 'offline' && hotels.length > 0 && (
        <div role="status" className="rounded-md border border-warning-500/30 bg-amber-50 text-amber-700 px-3 py-2 text-xs">
          Live hotel rates aren&apos;t connected. These are sample prices to plan with: check the live price before quoting.
        </div>
      )}
      <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3 text-sm text-[rgb(var(--text-secondary))]">
        <p className="min-w-0">
          Hotels in <span className="font-bold text-ink">{cityName}</span> · <span className="font-mono font-bold text-ink tnum whitespace-nowrap">{formatDateRange(checkin, checkout)}</span>
          {filteredOut > 0 && <span className="text-xs ml-2 whitespace-nowrap">({filteredOut} hidden by filters)</span>}
        </p>
        {(hotels.length > 0 || state === 'none') && <Pill variant={badge.variant} className="max-w-full whitespace-normal text-left leading-tight">{badge.label}</Pill>}
      </div>
      <HotelResults
        hotels={hotels} nights={nights} checkin={checkin} adults={adults}
        empty={filteredOut > 0 ? 'filtered' : state === 'none' ? 'none' : state === 'failed' ? 'failed' : 'sample'}
        stay={{ checkIn: checkin, checkOut: checkout, rooms: occupancy, nationality: sp.nationality ?? residence }}
        share={{ cityName, checkIn: checkin, checkOut: checkout, rooms: occupancy.map((r) => ({ adults: r.adults, children: r.children })) }}
      />
    </>
  );
}

function ResultsLoading({ cityName }: { cityName: string }) {
  return (
    <div role="status" className="space-y-3">
      <p className="text-sm text-[rgb(var(--text-secondary))]">Getting live hotel prices for {cityName}… this can take up to 20 seconds.</p>
      <div className="space-y-3" aria-hidden>
        {Array.from({ length: 4 }, (_, i) => <div key={i} className="h-40 rounded-lg bg-surface border border-border-subtle animate-pulse" />)}
      </div>
    </div>
  );
}

const HOTEL_CITIES = [
  { city: 'Paris', country: 'France', code: 'PAR', img: 'paris.jpg' },
  { city: 'Dubai', country: 'UAE', code: 'DXB', img: 'dubai.jpg' },
  { city: 'Bali', country: 'Indonesia', code: 'DPS', img: 'bali.jpg' },
  { city: 'Singapore', country: 'Singapore', code: 'SIN', img: 'singapore.jpg' },
  { city: 'Zurich', country: 'Switzerland', code: 'ZRH', img: 'alps.jpg' },
  { city: 'Bangkok', country: 'Thailand', code: 'BKK', img: 'bangkok.jpg' },
];

function nextWeekIso(offset = 0) {
  const d = new Date(); d.setDate(d.getDate() + 7 + offset); return d.toISOString().slice(0, 10);
}
