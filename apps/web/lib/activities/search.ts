// Server-only: one activity search across every supplier (Hotelbeds + Leamigo).
// Used by the Activities page and the builder's Add activity modal so both
// show the same inventory. Sample (mock) activities are only returned when no
// supplier has live results — never mixed in with live ones.

import { searchActivities, isLive as hotelbedsLive, type HotelbedsActivity } from '@gg/hotelbeds';
import { unstable_cache } from 'next/cache';
import { searchLeamigoActivities, isLive as leamigoLive, type LeamigoActivity, type LeamigoListing } from '@gg/leamigo';
import { activitiesForCity, cityInfo } from '@/lib/itinerary/mock-inventory';
import type { Activity } from '@/lib/itinerary/types';

// Leamigo pricing means a call per activity, seconds in a big city. Vercel's data
// cache is shared by every server instance, so one agent's search makes the next
// instant. Prices and availability are rechecked at booking.
const SEARCH_CACHE_S = 15 * 60;

type LeamigoResult = Awaited<ReturnType<typeof searchLeamigoActivities>>;
class IncompleteSearch extends Error { constructor(readonly result: LeamigoResult) { super('incomplete'); } }

type LeamigoInput = { cityId?: number; cityName?: string; countryCode?: string; adults: number; children: number; childAges?: number[]; optionsBudgetMs?: number };

// Inner cache, 3 minutes: keeps any usable answer, including one that ran out of time, so the next
// search for a big city is instant instead of waiting the full 30-45 s budget again. Only a search
// that found nothing because Leamigo failed is never kept.
const SHORT_CACHE_S = 3 * 60;
const shortSearch = unstable_cache(async (input: LeamigoInput) => {
  const r = await searchLeamigoActivities(input);
  if (r.partial && !r.activities.length && !r.listOnly.length) throw new Error('leamigo-failed');
  return r;
}, ['leamigo-activity-search-short-v1'], { revalidate: SHORT_CACHE_S });

const cachedSearch = unstable_cache(async (input: LeamigoInput) => {
  const result = await shortSearch(input);
  // A big city can't all be checked in one go, and that's kept: unchecked rows are checked when opened.
  // Only a search that found nothing because Leamigo failed isn't kept.
  // Nor is one that ran out of time, or a slow moment would show a low bookable count for 15 minutes.
  if (result.ranOut || (result.partial && !result.activities.length && !result.listOnly.length)) throw new IncompleteSearch(result);
  return result;
}, ['leamigo-activity-search-v9'], { revalidate: SEARCH_CACHE_S });

async function leamigoSearch(input: { cityId?: number; cityName?: string; countryCode?: string; adults: number; children: number; childAges?: number[]; optionsBudgetMs?: number }): Promise<LeamigoResult> {
  try {
    return await cachedSearch(input);
  } catch (e) {
    if (e instanceof IncompleteSearch) return e.result;
    console.error('[activities] leamigo', (e as Error)?.message ?? e);
    return { activities: [], listOnly: [], partial: true };
  }
}

export interface ActivitySearch {
  cityCode: string;
  fromDate: string;
  toDate: string;
  adults: number;
  children?: number;
  /** One age per child when known: tickets are chosen by age (a 1-year-old and an 8-year-old pay differently). */
  childAges?: number[];
  /** Also return products the supplier lists but we can't sell yet. Browsing only; never for building a trip automatically. */
  includeListOnly?: boolean;
  /** How long to spend checking options, for callers that can't wait for the usual time. */
  optionsBudgetMs?: number;
}

export interface ActivitySearchResult {
  activities: Activity[];
  source: 'live' | 'mock' | 'unsupported-city';
  /** Shown to agents only when nothing live came back. Plain wording. */
  warning?: string;
  /** hotelbeds + leamigo can be booked; listOnly can only be looked at. */
  counts: { hotelbeds: number; leamigo: number; listOnly: number };
  /** Display name of the searched city. */
  cityName: string;
  /** The supplier had more than could be priced in time. */
  partial?: boolean;
}

export async function searchAllActivities(q: ActivitySearch): Promise<ActivitySearchResult> {
  const adults = Math.max(1, q.adults || 1), children = Math.max(0, q.children ?? 0);
  const childAges = cleanAges(q.childAges, children);

  // A Leamigo-only city, outside our own catalogue ("LM-<leamigo city id>").
  const lmCity = /^LM-(\d+)$/i.exec(q.cityCode);
  if (lmCity) {
    const id = Number(lmCity[1]);
    const lm = await leamigoSearch({ cityId: id, adults, children, childAges, optionsBudgetMs: q.optionsBudgetMs });
    const listed = q.includeListOnly ? lm.listOnly.map(listingToApp(q.cityCode)) : [];
    return {
      activities: [...lm.activities.map(lmToApp(q.cityCode)), ...listed], source: 'live',
      counts: { hotelbeds: 0, leamigo: lm.activities.length, listOnly: listed.length },
      cityName: lm.activities[0]?.city ?? lm.listOnly[0]?.city ?? 'this city',
      partial: lm.partial,
    };
  }

  const city = cityInfo(q.cityCode);
  const [hb, lm] = await Promise.all([
    hotelbedsLive('activities')
      ? searchActivities({ cityCode: q.cityCode, fromDate: q.fromDate, toDate: q.toDate, paxAdults: adults, paxChildren: children, childAges })
          .catch((e) => { console.error('[activities] hotelbeds', e?.message ?? e); return { activities: [] as HotelbedsActivity[], source: 'mock' as const, warning: 'error' as string | undefined }; })
      : Promise.resolve({ activities: [] as HotelbedsActivity[], source: 'mock' as const, warning: undefined as string | undefined }),
    leamigoLive()
      ? leamigoSearch({ cityName: city.name, countryCode: city.countryCode, adults, children, childAges, optionsBudgetMs: q.optionsBudgetMs })
      : Promise.resolve({ activities: [] as LeamigoActivity[], listOnly: [] as LeamigoListing[] }),
  ]);
  if (hb.warning && hb.source !== 'live') console.error('[activities] hotelbeds warning', hb.warning);

  const listed = q.includeListOnly ? lm.listOnly.map(listingToApp(q.cityCode)) : [];
  const live = [...hb.activities.map(hbToApp), ...lm.activities.map(lmToApp(q.cityCode)), ...listed];
  const counts = { hotelbeds: hb.activities.length, leamigo: lm.activities.length, listOnly: listed.length };
  if (live.length) return { activities: live, source: 'live', counts, cityName: city.name, partial: (lm as { partial?: boolean }).partial };

  return {
    activities: activitiesForCity(q.cityCode),
    source: hb.source === 'unsupported-city' ? 'unsupported-city' : 'mock',
    warning: hb.warning === 'error' ? "Live prices couldn't load. Try again in a minute." : undefined,
    counts,
    cityName: city.name,
  };
}

/** Ages 0-17, one per child, or none at all (a partial list would price some children by guess). */
export function cleanAges(ages: unknown, children: number): number[] | undefined {
  if (!Array.isArray(ages) || !children) return undefined;
  const ok = ages.slice(0, children).map(Number).filter((a) => Number.isInteger(a) && a >= 0 && a <= 17);
  return ok.length === children ? ok : undefined;
}

function hbToApp(a: HotelbedsActivity): Activity {
  return {
    id: a.id, name: a.name, category: 'tour', durationMin: a.durationMin,
    pricePaise: a.pricePaise, perPersonPaise: a.perPersonPaise, priceBasis: 'person',
    cityCode: a.cityCode, thumb: a.thumb, description: a.description,
  };
}

const listingToApp = (cityCode: string) => (a: LeamigoListing): Activity => ({
  id: `LML-${a.activityId}`,
  name: a.title,
  category: 'tour',
  durationMin: a.durationMin,
  pricePaise: a.fromPaise ?? 0,
  cityCode,
  thumb: a.thumb,
  description: a.description,
  listOnly: { activityId: a.activityId, checked: a.checked },
  supplierCategory: a.category,
  supplierName: a.supplierName,
  supplierVerified: a.supplierVerified,
});

const lmToApp = (cityCode: string) => (a: LeamigoActivity): Activity => ({
  id: a.id,
  name: a.title,
  category: 'tour',
  durationMin: a.durationMin,
  pricePaise: a.pricePaise,
  perPersonPaise: a.perPersonPaise,
  priceBasis: a.priceBasis,
  cityCode,
  thumb: a.thumb,
  // First segment is the option name — booking reads it back as the voucher sub-line.
  description: [a.optionName, a.description, a.freeCancellation ? 'Free cancellation' : 'Non-refundable'].filter(Boolean).join(' · '),
  leamigo: {
    activityId: a.activityId, optionId: a.optionId, ticketId: a.ticketId, quantity: a.quantity,
    openDated: a.bookingType === 'open_dated', freeCancellation: a.freeCancellation, cancellationRules: a.cancellationRules,
    timed: a.bookingType === 'date_time_required',
    lines: a.lines,
  },
  options: a.options,
  supplierCategory: a.category,
  supplierName: a.supplierName,
  supplierVerified: a.supplierVerified,
});
