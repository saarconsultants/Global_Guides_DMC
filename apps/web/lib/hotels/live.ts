// Server-only: every live hotel supplier for one city and stay, in the app's Hotel shape.
// Hotelbeds (when switched on) and Unifystays (when its key is set) are asked in
// parallel; one failing never hides the other.

import { searchHotels as hotelbedsSearch, isLive as hotelbedsLive, type HotelbedsHotel } from '@gg/hotelbeds';
import { searchUnifyHotels, unifyIsLive } from '@/lib/hotels/unifystays';
import { searchContractHotels } from '@/lib/contracts/store';
import type { Hotel, Room, StarRating } from '@/lib/itinerary/types';

export const anyHotelSupplierLive = () => hotelbedsLive('hotels') || unifyIsLive();

export function hotelbedsToApp(h: HotelbedsHotel): Hotel {
  return {
    id: h.id, name: h.name, stars: h.stars, address: h.address, cityCode: h.cityCode,
    thumb: h.thumb, rating: h.rating, refundable: h.refundable, mealPlan: h.mealPlan,
    pricePerNightPaise: h.pricePerNightPaise, room: h.room, allImages: h.allImages, latitude: h.latitude, longitude: h.longitude,
    // Kept with the trip: booking uses these rates rather than searching again.
    roomOptions: h.roomOptions, rateKey: h.rateKey,
  };
}

type LiveSearchInput = {
  cityCode: string; checkIn: string; checkOut: string; rooms: Room[];
  /** Country of residence (Hotelbeds source market) and nationality (Unifystays), ISO alpha-2. */
  market?: string; nationality?: string; minStars?: StarRating;
  /** For callers with a tight time limit (trip composer, AI planner): fewer pages, shorter price wait. */
  fast?: boolean;
  /** Also return live hotels with no price yet (`needsPriceCheck`), after the priced ones. Only for screens with a Check price button. */
  includeUnpriced?: boolean;
  /** Show the list after this long and let the screen fill in late prices (pendingSearchIds). */
  priceWaitMs?: number;
};
type LiveSearchResult = { hotels: Hotel[]; source: 'live' | 'mock' | 'unsupported-city'; warning?: string; failed: boolean; pendingSearchIds?: string[] };

// Identical searches running at the same moment share one supplier request (the AI planner and the
// trip composer both search every city in the same tick). In-flight only: no stale prices are kept.
const inflight = new Map<string, Promise<LiveSearchResult>>();

export function searchLiveHotels(input: LiveSearchInput): Promise<LiveSearchResult> {
  const key = [
    input.cityCode, input.checkIn, input.checkOut,
    JSON.stringify(input.rooms.map((r) => [r.adults, r.children ?? 0, r.childAges ?? []])),
    input.market ?? '', input.nationality ?? '', input.minStars ?? '', input.fast ? 1 : 0, input.includeUnpriced ? 1 : 0, input.priceWaitMs ?? '',
  ].join('|');
  const running = inflight.get(key);
  if (running) return running;
  const p = searchLive(input).finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

async function searchLive(input: LiveSearchInput): Promise<LiveSearchResult> {
  const [hb, us, cr] = await Promise.allSettled([
    hotelbedsLive('hotels')
      ? hotelbedsSearch({ cityCode: input.cityCode, checkIn: input.checkIn, checkOut: input.checkOut, rooms: input.rooms, minStars: input.minStars, ...(input.market ? { sourceMarket: input.market } : {}) })
      : Promise.resolve(null),
    unifyIsLive()
      ? searchUnifyHotels({ cityCode: input.cityCode, checkIn: input.checkIn, checkOut: input.checkOut, rooms: input.rooms, nationality: input.nationality ?? input.market, minStars: input.minStars, ...(input.fast ? { maxPages: 1, waitMs: 5_000, enoughPriced: 12 } : input.priceWaitMs ? { waitMs: input.priceWaitMs } : {}) })
      : Promise.resolve(null),
    // Offline contracts (Admin › Contracts): resorts priced from the supplier's rate sheet, booked on request.
    searchContractHotels({ cityCode: input.cityCode, checkIn: input.checkIn, checkOut: input.checkOut, rooms: input.rooms, nationality: input.nationality ?? input.market }),
  ]);
  const warnings: string[] = [];
  const hotels: Hotel[] = [];
  const checkable: Hotel[] = [];
  let hbSource: 'live' | 'mock' | 'unsupported-city' | null = null;
  if (hb.status === 'fulfilled' && hb.value) {
    hbSource = hb.value.source;
    if (hb.value.source === 'live') hotels.push(...hb.value.hotels.map(hotelbedsToApp));
    if (hb.value.warning) warnings.push(hb.value.warning);
  } else if (hb.status === 'rejected') warnings.push(`Hotelbeds: ${hb.reason?.message ?? 'search failed'}`);
  if (us.status === 'fulfilled' && us.value) {
    hotels.push(...us.value.hotels);
    if (input.includeUnpriced) checkable.push(...us.value.checkable);
    if (us.value.warning) warnings.push(us.value.warning);
  } else if (us.status === 'rejected') warnings.push(`Unifystays: ${us.reason?.message ?? 'search failed'}`);
  if (cr.status === 'fulfilled') hotels.unshift(...cr.value.filter((h) => !input.minStars || h.stars >= input.minStars));
  else warnings.push(`Contracts: ${cr.reason?.message ?? 'search failed'}`);
  if (warnings.length) console.error('[hotels] supplier warnings', warnings.join(' | '));
  hotels.push(...checkable);
  return {
    hotels,
    source: hotels.length ? 'live' : hbSource === 'unsupported-city' ? 'unsupported-city' : 'mock',
    // Supplier detail (names, file paths) stays in the server log above; screens get neutral wording.
    warning: warnings.length ? 'Some hotel rates could not load.' : undefined,
    // A supplier errored (timeout, outage), as opposed to answering "no hotels for these dates".
    failed: hb.status === 'rejected' || us.status === 'rejected',
    pendingSearchIds: us.status === 'fulfilled' ? us.value?.pendingSearchIds : undefined,
  };
}
