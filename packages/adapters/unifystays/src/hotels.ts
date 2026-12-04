// Hotel search: city → place_id (autocomplete), then search + price polling.
// Prices are for the whole stay and all rooms, in INR (we ask for it on every call).

import { usCall } from './client';

export interface UnifyRoomRequest { adults: number; childAges: number[] }

export interface UnifyHotel {
  hotelId: string;
  name: string;
  stars: number;
  address: string;
  city: string;
  countryCode: string;
  latitude?: number;
  longitude?: number;
  image?: string;
  facilities: string[];
  /** Whole stay, all rooms, INR paise. */
  totalPaise: number;
  refundable: boolean | null;
  freeCancellationUntil: string | null;
  supplier: string | null;
}

export interface UnifySearchResult {
  hotels: UnifyHotel[];
  /** Hotels the search listed that ended with no price (sold out, unmapped, supplier error). */
  unpriced: number;
  /** No price yet, but a supplier may still quote it from the room search ("Check price"). `totalPaise` is 0. */
  checkable: UnifyHotel[];
  placeName?: string;
  warning?: string;
  /** Searches still being priced: the screen can keep asking with searchPrices() and fill prices in. */
  pendingSearchIds?: string[];
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const placeCache = new Map<string, { at: number; id: number | null; name?: string }>();
const PLACE_TTL = 48 * 3600_000;   // the docs' advice for autocomplete
const MISS_TTL = 10 * 60_000;      // a miss is retried sooner: it may be a hiccup, not a missing city
const POLL_MS = 2_000;

/** Unifystays allows 1-5 adults and at most 5 guests (adults + children) per room. */
export const MAX_GUESTS_PER_ROOM = 5;
export const OCCUPANCY_MESSAGE = 'This hotel supplier takes at most 5 guests per room, adults and children together. Add another room.';
export const roomsTooFull = (rooms: UnifyRoomRequest[]) => rooms.some((r) => r.adults + r.childAges.length > MAX_GUESTS_PER_ROOM);

/** The place_id for a city: exact name in the right country first, then the biggest place in that country.
 *  With a country given, a place in another country is never used. */
export async function resolvePlace(cityName: string, countryCode?: string): Promise<{ id: number; name: string } | null> {
  const key = `${norm(cityName)}|${countryCode ?? ''}`;
  const hit = placeCache.get(key);
  if (hit && Date.now() - hit.at < (hit.id ? PLACE_TTL : MISS_TTL)) return hit.id ? { id: hit.id, name: hit.name ?? cityName } : null;
  const r = await usCall<any>('/destinations/autocomplete', { query: { q: cityName, types: 'place', limit: '10' } });
  const places: any[] = (r?.data?.results ?? []).filter((p: any) => p.type === 'place' && p.place_id);
  const inCountry = countryCode ? places.filter((p) => String(p.country_code).toUpperCase() === countryCode.toUpperCase()) : places;
  const pool = inCountry;
  const pick = pool.find((p) => norm(p.display_name) === norm(cityName)) ?? [...pool].sort((a, b) => (b.hotel_count ?? 0) - (a.hotel_count ?? 0))[0];
  placeCache.set(key, { at: Date.now(), id: pick ? Number(pick.place_id) : null, name: pick?.display_name });
  return pick ? { id: Number(pick.place_id), name: String(pick.display_name) } : null;
}

const priced = (p: any) => (p?.status === 'live' || p?.status === 'recent') && Number.isFinite(p?.amount);

/** Still being asked, or failed for a reason worth retrying. Never `no_price` (sold out) or `not_mapped`. */
const checkable = (p: any) => p?.status === 'checking' || (p?.status === 'unpriced' && p?.reason !== 'not_mapped');

function toHotel(h: any, unpriced = false): UnifyHotel | null {
  const p = h.price;
  if (!unpriced && (!priced(p) || p.currency !== 'INR')) return null;   // never show a guessed or unconverted price
  return {
    hotelId: String(h.hotel_id), name: String(h.hotel_name ?? ''), stars: Number(h.stars) || 0,
    address: String(h.address ?? ''), city: String(h.city ?? ''), countryCode: String(h.country ?? ''),
    latitude: Number.isFinite(h.latitude) ? h.latitude : undefined, longitude: Number.isFinite(h.longitude) ? h.longitude : undefined,
    image: h.main_image_url ?? undefined, facilities: Array.isArray(h.facilities) ? h.facilities : [],
    totalPaise: unpriced ? 0 : Number(p.amount), refundable: unpriced ? null : p.is_refundable ?? null,
    freeCancellationUntil: unpriced ? null : p.free_cancellation_until ?? null, supplier: unpriced ? null : p.supplier_code ?? null,
  };
}

type Page = { cards: Map<string, any>; searchId?: string; status: string; nextCursor: string | null; trace?: number[] };

/** One page of search: its first answer, before prices finish. */
async function startPage(body: any): Promise<Page> {
  const r = await usCall<any>('/hotels/search', { method: 'POST', body });
  return {
    cards: new Map<string, any>((r?.data?.hotels ?? []).map((h: any) => [String(h.hotel_id), h])),
    searchId: r?.data?.search_id, status: r?.data?.refresh_status ?? 'COMPLETE', nextCursor: r?.data?.next_cursor ?? null, trace: [],
  };
}

/** Poll a page's prices until complete or `until`. */
async function pollPage(page: Page, until: number, enough: () => boolean = () => false): Promise<void> {
  while (page.searchId && (page.status === 'PENDING' || page.status === 'REFRESHING') && Date.now() < until && !enough()) {
    await new Promise((res) => setTimeout(res, POLL_MS));
    try {
      const u = await usCall<any>(`/hotels/search/${encodeURIComponent(page.searchId)}/prices`);
      for (const h of u?.data?.hotels ?? []) {
        const card = page.cards.get(String(h.hotel_id));
        if (card) { card.price = h.price; card.supplier_prices = h.supplier_prices; }   // replace, never merge
      }
      page.status = u?.data?.status ?? 'COMPLETE';
      page.trace?.push([...page.cards.values()].filter((h) => priced(h.price)).length);
    } catch { break; }   // an expired search keeps what it already priced
  }
}

type SearchInput = {
  cityName: string; countryCode?: string; checkIn: string; checkOut: string;
  rooms: UnifyRoomRequest[]; nationality?: string; minStars?: number;
  /** Pages of 100 hotels. Each page is one request against the per-minute limit. */
  maxPages?: number; waitMs?: number;
  /** Stop waiting for prices once this many hotels are priced (callers that pick a hotel themselves). */
  enoughPriced?: number;
};

// Repeat and parallel identical searches share one request for 90s (per-minute and monthly limits).
// Prices are re-checked at booking, so this short reuse is safe. Room offers and prebook are never cached.
const CACHE_MS = 90_000;
const cache = new Map<string, { at: number; promise: Promise<UnifySearchResult> }>();

export function searchHotels(input: SearchInput): Promise<UnifySearchResult> {
  const key = [norm(input.cityName), input.countryCode ?? '', input.checkIn, input.checkOut,
    input.rooms.map((r) => `${r.adults}-${r.childAges.join('.')}`).join(','), (input.nationality ?? 'IN').toUpperCase(),
    input.minStars ?? '', input.maxPages ?? 2, input.waitMs ?? 12_000, input.enoughPriced ?? ''].join('|');
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.promise;
  const promise = runSearch(input);
  for (const [k, v] of cache) if (Date.now() - v.at >= CACHE_MS) cache.delete(k);
  cache.set(key, { at: Date.now(), promise });
  // Keep neither failures nor empty (still pricing) results.
  promise.then((r) => { if (!r.hotels.length) cache.delete(key); }, () => cache.delete(key));
  return promise;
}

async function runSearch(input: SearchInput): Promise<UnifySearchResult> {
  if (roomsTooFull(input.rooms)) return { hotels: [], unpriced: 0, checkable: [], warning: OCCUPANCY_MESSAGE };
  const t0 = Date.now(), lap: string[] = [];
  const place = await resolvePlace(input.cityName, input.countryCode);
  if (!place) return { hotels: [], unpriced: 0, checkable: [], warning: `Unifystays has no destination called ${input.cityName}.` };
  const body: any = {
    destination: { type: 'place', id: place.id },
    check_in: input.checkIn, check_out: input.checkOut,
    nationality: (input.nationality ?? 'IN').toUpperCase(),
    rooms: input.rooms.map((r) => ({ adults: Math.max(1, r.adults), child_ages: r.childAges })),
    limit: 100, pricing_mode: 'instant', sort: 'recommended',
    ...(input.minStars ? { star_ratings: [1, 2, 3, 4, 5].filter((s) => s >= input.minStars!) } : {}),
  };
  lap.push(`place ${Date.now() - t0}ms`);
  const waitMs = input.waitMs ?? 12_000;
  // Ask for every page first (the cursor comes with the first answer), then price them all at once:
  // the same requests as page-by-page, without waiting out one page's prices before asking for the next.
  const pages: Page[] = [];
  let cursor: string | null = null;
  for (let i = 0; i < (input.maxPages ?? 2); i++) {
    const p: Page = await startPage(cursor ? { ...body, cursor } : body);
    pages.push(p);
    lap.push(`page${i + 1} ${Date.now() - t0}ms (${p.cards.size} hotels, ${p.status})`);
    cursor = p.nextCursor;
    if (!cursor) break;
  }
  const until = Date.now() + waitMs;
  const pricedNow = () => pages.reduce((n, p) => n + [...p.cards.values()].filter((h) => priced(h.price)).length, 0);
  const enough = input.enoughPriced ? () => pricedNow() >= input.enoughPriced! : undefined;
  await Promise.all(pages.map((p) => pollPage(p, until, enough)));
  lap.push(`prices ${Date.now() - t0}ms (${pages.map((p) => p.status).join('/')}) priced per poll ${pages.map((p) => p.trace?.join(',')).join(' / ')}`);
  console.log('[unifystays] search timing', input.cityName, lap.join(' · '));
  const all = new Map<string, any>();
  for (const p of pages) for (const [k, v] of p.cards) all.set(k, v);
  const hotels = [...all.values()].map((h) => toHotel(h)).filter((h): h is UnifyHotel => !!h);
  const checkableHotels = [...all.values()].filter((h) => !priced(h.price) && checkable(h.price)).map((h) => toHotel(h, true)!);
  let warning: string | undefined;
  if (!all.size) warning = `Unifystays found no hotels in ${place.name} for these dates.`;
  else if (!hotels.length) {
    // Say why every card was dropped (no live price, or not in INR) so an empty result is explainable.
    const why = new Map<string, number>();
    for (const h of all.values()) { const k = `${h.price?.status ?? 'no price'}${h.price?.reason ? ' ' + h.price.reason : ''}${h.price?.currency && h.price.currency !== 'INR' ? ' ' + h.price.currency : ''}`; why.set(k, (why.get(k) ?? 0) + 1); }
    warning = `Unifystays found ${all.size} hotels in ${place.name} but none had a bookable INR price (${[...why].map(([k, n]) => `${n} ${k}`).join(', ')}).`;
  }
  if (warning) console.error('[unifystays]', warning);
  const pendingSearchIds = pages.filter((p) => p.searchId && (p.status === 'PENDING' || p.status === 'REFRESHING')).map((p) => p.searchId!);
  return { hotels, unpriced: all.size - hotels.length, checkable: checkableHotels, placeName: place.name, warning, ...(pendingSearchIds.length ? { pendingSearchIds } : {}) };
}

/** One look at searches still being priced (from pendingSearchIds): prices found so far, and whether all are final. */
export async function searchPrices(searchIds: string[]): Promise<{ prices: Array<{ hotelId: string; totalPaise: number; refundable: boolean | null }>; done: boolean }> {
  const prices: Array<{ hotelId: string; totalPaise: number; refundable: boolean | null }> = [];
  let done = true;
  await Promise.all(searchIds.map(async (id) => {
    try {
      const u = await usCall<any>(`/hotels/search/${encodeURIComponent(id)}/prices`);
      for (const h of u?.data?.hotels ?? []) {
        if (priced(h.price) && h.price.currency === 'INR') prices.push({ hotelId: String(h.hotel_id), totalPaise: Number(h.price.amount), refundable: h.price.is_refundable ?? null });
      }
      const st = u?.data?.status;
      if (st === 'PENDING' || st === 'REFRESHING') done = false;
    } catch { /* expired or refused: keep what we have, this search is finished */ }
  }));
  return { prices, done };
}
