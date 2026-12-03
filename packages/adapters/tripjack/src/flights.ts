import { tjPost, isLive, TripjackHttpError } from './client';
import type { FlightSearchInput, FlightSearchResult, FlightOffer, Segment } from './types';
import flightFixture from '../fixtures/flight-search.json';

// Tripjack v1 air search (path and response shape from a real 2026-05 response).
const SEARCH_PATH = '/fms/v1/air-search-all';

// Simple in-process cache to dedupe Tripjack calls (React strict mode dev double-renders
// + repeated searches eat your rate-limit quota fast). Survives only the Node process.
const CACHE_TTL_MS = 90_000;
const cache = new Map<string, { at: number; result: FlightSearchResult }>();
const inflight = new Map<string, Promise<FlightSearchResult>>();

function cacheKey(input: FlightSearchInput): string {
  return JSON.stringify({
    l: input.legs.map((x) => `${x.fromIATA}>${x.toIATA}@${x.date}`),
    a: input.adults, c: input.children, i: input.infants,
    cb: input.cabin, d: input.directOnly ? 1 : 0,
    pa: (input.preferredAirlines ?? []).sort(),
    ft: input.fareType ?? 'REGULAR',
  });
}

export async function searchFlights(input: FlightSearchInput): Promise<FlightSearchResult> {
  if (!isLive()) {
    // Made-up sample fares are for local development only: on a real deployment a missing
    // key is an outage, which every caller already shows as "fares unavailable".
    if (process.env.NODE_ENV === 'production') throw new TripjackHttpError(503, '');
    // No sample return tickets: the one-way samples already show the layout.
    return input.legs.length > 1 ? { searchedAt: new Date().toISOString(), offers: [], source: 'mock' } : mockResult(input);
  }

  const key = cacheKey(input);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
    return hit.result;
  }
  // Dedupe concurrent identical requests (the strict-mode double render problem)
  const pending = inflight.get(key);
  if (pending) return pending;

  const promise = (async () => {
    const body = {
      searchQuery: {
        cabinClass: input.cabin,
        preferredAirline: (input.preferredAirlines ?? []).map((code) => ({ code })),
        searchModifiers: {
          pfts: [input.fareType ?? 'REGULAR'],
          isDirectFlight: input.directOnly ?? false,
          isConnectingFlight: false,
        },
        routeInfos: input.legs.map((l) => ({
          fromCityOrAirport: { code: l.fromIATA.toUpperCase() },
          toCityOrAirport: { code: l.toIATA.toUpperCase() },
          travelDate: l.date,
        })),
        paxInfo: { ADULT: input.adults, CHILD: input.children, INFANT: input.infants },
      },
    };
    // Search is read-only/idempotent → safe to retry once on a transient gateway 502.
    const raw = await tjPost<any>(SEARCH_PATH, body, { retries: 1 });
    const result = normalise(raw, input);
    for (const [k, v] of cache) if (Date.now() - v.at >= CACHE_TTL_MS) cache.delete(k);
    cache.set(key, { at: Date.now(), result });
    return result;
  })();
  inflight.set(key, promise);
  try { return await promise; } finally { inflight.delete(key); }
}

/** Fare for the whole party from Tripjack's per-passenger fares (fd.<PAXTYPE>.fC is ONE traveller's fare).
 *  A child pays the adult fare unless the supplier sent a child fare. No adult fare, or an infant searched
 *  with no infant fare, gives null: the offer is dropped rather than priced with a guess. Rupees in, paise out. */
export function partyFare(
  fd: { ADULT?: { fC?: { TF?: number; BF?: number } }; CHILD?: { fC?: { TF?: number; BF?: number } }; INFANT?: { fC?: { TF?: number; BF?: number } } } | undefined,
  pax: { adults: number; children: number; infants: number },
): { baseFarePaise: number; taxesPaise: number; totalPaise: number; perAdultPaise: number } | null {
  const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) && x > 0 ? x : 0; };
  const a = { tf: n(fd?.ADULT?.fC?.TF), bf: n(fd?.ADULT?.fC?.BF) };
  if (!a.tf) return null;
  const c = fd?.CHILD?.fC?.TF != null ? { tf: n(fd.CHILD.fC.TF), bf: n(fd.CHILD.fC.BF) } : a;
  const adults = Math.max(1, Math.floor(pax.adults) || 1), children = Math.max(0, Math.floor(pax.children) || 0), infants = Math.max(0, Math.floor(pax.infants) || 0);
  if (infants && fd?.INFANT?.fC?.TF == null) return null;
  const i = { tf: n(fd?.INFANT?.fC?.TF), bf: n(fd?.INFANT?.fC?.BF) };
  const total = Math.round((a.tf * adults + c.tf * children + i.tf * infants) * 100);
  const base = Math.round((a.bf * adults + c.bf * children + i.bf * infants) * 100);
  return { baseFarePaise: base, taxesPaise: total - base, totalPaise: total, perAdultPaise: Math.round(a.tf * 100) };
}

function mockResult(input: FlightSearchInput): FlightSearchResult {
  // Baked fixture with the searched airports at the ends. Fixture city names would be wrong for
  // another route, so only the codes are kept; intermediate stops stay as they are.
  const fx = JSON.parse(JSON.stringify(flightFixture)) as FlightSearchResult;
  const leg = input.legs[0]!;
  fx.offers.forEach((o) => {
    const first = o.segments[0]!, last = o.segments[o.segments.length - 1]!;
    first.departureAirport = { code: leg.fromIATA };
    last.arrivalAirport = { code: leg.toIATA };
    // Fixture fares are per adult and carry no infant fare: price the party like live, infants at no charge.
    const f = partyFare({ ADULT: { fC: { TF: o.fare.totalPaise / 100, BF: o.fare.baseFarePaise / 100 } } }, { ...input, infants: 0 })!;
    o.fare = { ...o.fare, ...f, travellers: input.adults + input.children + input.infants };
  });
  fx.offers.sort((a, b) => a.fare.totalPaise - b.fare.totalPaise);
  fx.source = 'mock';
  fx.searchedAt = new Date().toISOString();
  return fx;
}

const segmentOf = (s: any): Segment => ({
  id: String(s.id),
  airlineCode: s?.fD?.aI?.code ?? s?.fD?.al?.code ?? '',
  airlineName: s?.fD?.aI?.name ?? s?.fD?.al?.name ?? '',
  isLcc: !!(s?.fD?.aI?.isLcc ?? s?.fD?.al?.isLcc),
  flightNumber: s?.fD?.fN ?? '',
  equipment: s?.fD?.eT,
  departureAirport: s?.da ?? { code: '' },
  arrivalAirport: s?.aa ?? { code: '' },
  departureAt: s?.dt ?? '',
  arrivalAt: s?.at ?? '',
  durationMin: Number(s?.duration ?? 0),
});

/** Segments split into the way out and the way back. The supplier marks return segments (isRs). Without both, it is not a return ticket. */
export function splitReturn(sis: any[], back: { fromIATA: string; toIATA: string }): { out: any[]; ret: any[] } | null {
  const out = sis.filter((s) => !s?.isRs), ret = sis.filter((s) => s?.isRs);
  if (!out.length || !ret.length) return null;
  // The way back must end where the trip began: anything else is not the ticket that was asked for.
  const ends = [ret[ret.length - 1]?.aa?.code, ret[ret.length - 1]?.aa?.cityCode];
  return ends.includes(back.toIATA.toUpperCase()) ? { out, ret } : null;
}

export function normalise(raw: any, input: Pick<FlightSearchInput, 'adults' | 'children' | 'infants'> & { legs?: FlightSearchInput['legs'] }): FlightSearchResult {
  // Built from a real Tripjack v1 air-search-all response (2026-05).
  // Tripjack's flight-search uses `aI` for airline (note: post-booking docs use `al` — inconsistent across their APIs).
  const offers: FlightOffer[] = [];
  // A return search also answers one-way lists; only COMBO holds return tickets priced as one fare.
  const isReturn = input.legs?.length === 2 && input.legs[1]!.toIATA.toUpperCase() === input.legs[0]!.fromIATA.toUpperCase();
  const infos = raw?.searchResult?.tripInfos;
  const tripInfos: any[] = isReturn ? infos?.COMBO ?? [] : infos?.ONWARD ?? raw?.tripInfos ?? [];
  for (const t of tripInfos) {
    const sis: any[] = t?.sI ?? [];
    const split = isReturn ? splitReturn(sis, input.legs![1]!) : null;
    if (isReturn && !split) continue;
    const segments: Segment[] = (split?.out ?? sis).map(segmentOf);
    // shortcut: uses the first fare family as Tripjack lists it; picking the cheapest blindly could surface a
    // restricted (corporate/SME) fare. Revisit with a captured live response.
    const tp = t?.totalPriceList?.[0];
    const fare = partyFare(tp?.fd, input);
    if (!fare) continue;
    const bI = tp?.fd?.ADULT?.bI ?? {};
    const checkInBag = bI?.iB ? String(bI.iB) : undefined;
    const cabinBag = bI?.cB ? String(bI.cB) : undefined;
    const baggage = [checkInBag && `Check-in ${checkInBag}`, cabinBag && `Cabin ${cabinBag}`].filter(Boolean).join(' · ') || undefined;
    const cabin = (tp?.fd?.ADULT?.cc as any) ?? 'ECONOMY';
    const fareId: string = tp?.fareIdentifier ?? 'REGULAR';
    offers.push({
      priceId: tp?.id ?? '',
      segments,
      ...(split ? { returnSegments: split.ret.map(segmentOf) } : {}),
      refundable: tp?.fd?.ADULT?.rT === 1,
      cabin,
      fareType: fareId,
      baggage,
      // Tripjack prices each passenger type; the offer carries the whole party's fare.
      fare: { ...fare, currency: 'INR', travellers: input.adults + input.children + input.infants },
    });
  }
  offers.sort((a, b) => a.fare.totalPaise - b.fare.totalPaise);
  return { searchedAt: new Date().toISOString(), offers, source: 'live' };
}
