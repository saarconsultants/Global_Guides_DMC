import { decodeRooms, encodeRooms } from '@/lib/hotels/occupancy';
import type { Room } from '@/lib/itinerary/types';
import { HotelSearchForm } from '@/components/hotels/search-form';
import { HotelResults } from '@/components/hotels/results';
import { hotelsForCity, CITY_BANK } from '@/lib/itinerary/mock-inventory';
import { Pill } from '@/components/ui/pill';
import { searchLiveHotels, anyHotelSupplierLive } from '@/lib/hotels/live';
import { isLiveHotelId } from '@/lib/hotels/supplier';
import { captureException } from '@/lib/observability';
import type { Hotel } from '@/lib/itinerary/types';
import { promoSrc } from '@/lib/promos';
import Link from 'next/link';
import { RouteCode } from '@/components/ui/pass';
import { formatDateRange } from '@/lib/utils';
import { todayIST } from '@/lib/format';

export const dynamic = 'force-dynamic';

interface PageProps {
  searchParams: Promise<{ city?: string; checkin?: string; checkout?: string; adults?: string; rooms?: string; children?: string; occ?: string; nationality?: string; residence?: string; star?: string; board?: string; refundable?: string; sort?: string }>;
}

export const metadata = { title: 'Hotels' };

export default async function HotelsPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const city = (sp.city ?? 'PAR').toUpperCase();
  // `||` not `??`: a cleared date field arrives as an empty string.
  const checkin = sp.checkin || nextWeekIso();
  const checkout = sp.checkout || nextWeekIso(3);
  // Room-by-room guests; the older flat params still work for saved links.
  const legacyRooms = Math.max(1, Math.min(4, parseInt(sp.rooms ?? '1', 10) || 1));
  const legacyChildren = Math.max(0, Math.min(3, parseInt(sp.children ?? '0', 10) || 0));
  const occupancy: Room[] = decodeRooms(sp.occ) ?? Array.from({ length: legacyRooms }, () => ({
    adults: parseInt(sp.adults ?? '2', 10) || 2, children: legacyChildren, childAges: Array.from({ length: legacyChildren }, () => 8),
  }));
  const adults = String(occupancy.reduce((sum, r) => sum + r.adults, 0));
  const residence = sp.residence ?? 'IN';
  const hasQuery = !!sp.city;

  const cityName = CITY_BANK[city]?.name ?? city;
  const nights = Math.max(1, Math.round((new Date(checkout).getTime() - new Date(checkin).getTime()) / 86_400_000) || 1);

  let hotels: Hotel[] = [];
  let source: 'live' | 'mock' | 'unsupported-city' = 'mock';
  let warning: string | undefined;

  // Guard bad dates before calling a supplier (past check-in, or check-out not after check-in).
  const ISO = /^\d{4}-\d{2}-\d{2}$/;
  const dateInvalid = hasQuery && (!ISO.test(checkin) || !ISO.test(checkout) || checkin < todayIST() || checkout <= checkin);

  if (hasQuery && !dateInvalid) {
    if (anyHotelSupplierLive()) {
      try {
        const res = await searchLiveHotels({ cityCode: city, checkIn: checkin, checkOut: checkout, rooms: occupancy, market: residence, nationality: sp.nationality ?? residence, includeUnpriced: true });
        source = res.source;
        warning = res.warning;
        // Live or sample, never both.
        hotels = source === 'live'
          ? res.hotels
          : hotelsForCity(city);
      } catch (e: any) {
        source = 'mock';
        console.error('[hotels-search] supplier error', e);
        warning = 'Live prices couldn\'t load. Try again in a minute.';
        void captureException(e, { scope: 'hotels-search', city, checkin, checkout });
        hotels = hotelsForCity(city);
      }
    } else {
      hotels = hotelsForCity(city);
    }
  }

  // ── Apply filters + sort (client-chosen, applied server-side) ──
  const totalBeforeFilter = hotels.length;
  if (sp.star) {
    if (sp.star === '4plus') hotels = hotels.filter((h) => h.stars >= 4);
    else { const s = parseInt(sp.star, 10); if (s) hotels = hotels.filter((h) => h.stars === s); }
  }
  if (sp.board) hotels = hotels.filter((h) => h.mealPlan === sp.board);
  if (sp.refundable === '1') hotels = hotels.filter((h) => h.refundable);
  const sort = sp.sort ?? 'price-asc';
  hotels = [...hotels].sort((a, b) => {
    if (!!a.needsPriceCheck !== !!b.needsPriceCheck) return a.needsPriceCheck ? 1 : -1;   // unpriced always last
    if (sort === 'price-desc')  return b.pricePerNightPaise - a.pricePerNightPaise;
    if (sort === 'stars-desc')  return b.stars - a.stars || a.pricePerNightPaise - b.pricePerNightPaise;
    if (sort === 'rating-desc') return (b.rating?.score ?? 0) - (a.rating?.score ?? 0);
    return a.pricePerNightPaise - b.pricePerNightPaise; // price-asc default
  });
  const filteredOut = totalBeforeFilter - hotels.length;

  const liveCount = hotels.filter((h) => isLiveHotelId(h.id) && !h.needsPriceCheck).length;
  const checkCount = hotels.length - hotels.filter((h) => !h.needsPriceCheck).length;
  const badge =
    source === 'live'
      ? { variant: 'live' as const, label: `${liveCount} with live prices${checkCount ? ` · ${checkCount} to check` : ''}` }
      : source === 'unsupported-city'
      ? { variant: 'warning' as const, label: `Sample prices — live rates aren't available for ${cityName}` }
      : { variant: 'warning' as const, label: 'Sample prices — live rates unavailable right now' };

  return (
    <div className="pb-12">
      <HotelSearchForm heroImg={promoSrc('hero-hotels.jpg')} defaults={{ city, checkin, checkout, rooms: occupancy, nationality: sp.nationality, residence, star: sp.star, board: sp.board, refundable: sp.refundable, sort: sp.sort }} />

      <div className="shell pt-6 space-y-6">
        {dateInvalid && (
          <div className="rounded-md border border-danger-500/40 bg-danger-100 text-danger-500 px-4 py-3 text-sm" role="alert">
            Pick a check-in from today onwards and a check-out after it, then search again.
          </div>
        )}

        {!dateInvalid && warning && source !== 'live' && (
          <div className="rounded-md border border-warning-500/30 bg-amber-50 text-amber-700 px-3 py-2 text-xs">
            Live prices couldn&apos;t load. Try again in a minute. Showing sample prices for now.
          </div>
        )}

        {!hasQuery && (
          <section>
            <div className="mb-4">
              <h2 className="text-[20px] font-extrabold tracking-[-0.01em] text-ink">Where are they staying?</h2>
              <p className="mt-1 text-sm text-[rgb(var(--text-secondary))]">Wholesale rates on 250k+ properties</p>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
              {HOTEL_CITIES.map((d) => {
                const src = promoSrc(d.img);
                return (
                  <Link key={d.code} href={`/hotels?${new URLSearchParams({ city: d.code, checkin, checkout, occ: encodeRooms(occupancy) })}` as any} className="relative aspect-[4/5] rounded-lg overflow-hidden group bg-navy-900 lift">
                    {src && <img src={src} alt={d.city} loading="lazy" decoding="async" className="absolute inset-0 w-full h-full object-cover group-hover:scale-[1.04] transition-transform duration-300 ease-out" />}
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
          <>
            <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3 text-sm text-[rgb(var(--text-secondary))]">
              <p className="min-w-0">
                Hotels in <span className="font-bold text-ink">{cityName}</span> · <span className="font-mono font-bold text-ink tnum whitespace-nowrap">{formatDateRange(checkin, checkout)}</span>
                {filteredOut > 0 && <span className="text-xs ml-2 whitespace-nowrap">({filteredOut} hidden by filters)</span>}
              </p>
              <Pill variant={badge.variant} className="max-w-full whitespace-normal text-left leading-tight">{badge.label}</Pill>
            </div>
            <HotelResults hotels={hotels} nights={nights} checkin={checkin} adults={adults} stay={{ checkIn: checkin, checkOut: checkout, rooms: occupancy, nationality: sp.nationality ?? residence }} share={{ cityName, checkIn: checkin, checkOut: checkout, rooms: occupancy.map((r) => ({ adults: r.adults, children: r.children })) }} />
          </>
        )}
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
