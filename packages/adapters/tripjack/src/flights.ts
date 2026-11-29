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
    return mockResult(input);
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

function mockResult(input: FlightSearchInput): FlightSearchResult {
  // Use baked fixture but swap the route codes so the UI looks accurate.
  // The fixture fare is per adult; scale it to the party like a live result.
  const fx = JSON.parse(JSON.stringify(flightFixture)) as FlightSearchResult;
  const seats = Math.max(1, input.adults + input.children);
  fx.offers.forEach((o) => {
    o.segments.forEach((s) => {
      const leg = input.legs[0]!;
      s.departureAirport = { ...s.departureAirport, code: leg.fromIATA };
      s.arrivalAirport = { ...s.arrivalAirport, code: leg.toIATA };
    });
    o.fare = { ...o.fare, perAdultPaise: o.fare.totalPaise, baseFarePaise: o.fare.baseFarePaise * seats, taxesPaise: o.fare.taxesPaise * seats, totalPaise: o.fare.totalPaise * seats };
  });
  fx.offers.sort((a, b) => a.fare.totalPaise - b.fare.totalPaise);
  fx.source = 'mock';
  fx.searchedAt = new Date().toISOString();
  return fx;
}

type PaxType = 'ADULT' | 'CHILD' | 'INFANT';

/** Party fare for one price entry. Tripjack's fd.<PAXTYPE>.fC is the fare for ONE traveller of that
 *  type, so each is multiplied by the head count. A child with no child fare pays the adult fare. */
function partyFare(tp: any, input: Pick<FlightSearchInput, 'adults' | 'children' | 'infants'>): { total: number; base: number; perAdult: number } | null {
  const fc = (k: PaxType) => tp?.fd?.[k]?.fC ?? (k === 'CHILD' ? tp?.fd?.ADULT?.fC : undefined);
  const perAdult = Number(fc('ADULT')?.TF ?? 0);
  if (!(perAdult > 0)) return null;
  const counts: Array<[PaxType, number]> = [['ADULT', input.adults], ['CHILD', input.children], ['INFANT', input.infants]];
  let total = 0, base = 0;
  for (const [k, n] of counts) {
    if (!n) continue;
    const f = fc(k);
    if (!f) return null;   // an infant was searched but no infant fare came back: don't guess
    total += Number(f.TF ?? 0) * n;
    base += Number(f.BF ?? 0) * n;
  }
  return Number.isFinite(total) && total > 0 ? { total, base, perAdult } : null;
}

export function normalise(raw: any, input: Pick<FlightSearchInput, 'adults' | 'children' | 'infants'>): FlightSearchResult {
  // Built from a real Tripjack v1 air-search-all response (2026-05).
  // Tripjack's flight-search uses `aI` for airline (note: post-booking docs use `al` — inconsistent across their APIs).
  const offers: FlightOffer[] = [];
  const tripInfos: any[] = raw?.searchResult?.tripInfos?.ONWARD ?? raw?.tripInfos ?? [];
  for (const t of tripInfos) {
    const sis: any[] = t?.sI ?? [];
    const segments: Segment[] = sis.map((s) => ({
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
    }));
    // shortcut: uses the first fare family as Tripjack lists it; picking the cheapest blindly could surface a
    // restricted (corporate/SME) fare. Revisit with a captured live response.
    const tp = t?.totalPriceList?.[0];
    const fare = partyFare(tp, input);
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
      refundable: tp?.fd?.ADULT?.rT === 1,
      cabin,
      fareType: fareId,
      baggage,
      fare: {
        baseFarePaise: Math.round(fare.base * 100),
        taxesPaise: Math.round(fare.total * 100) - Math.round(fare.base * 100),
        totalPaise: Math.round(fare.total * 100),
        perAdultPaise: Math.round(fare.perAdult * 100),
        currency: 'INR',
      },
    });
  }
  offers.sort((a, b) => a.fare.totalPaise - b.fare.totalPaise);
  return { searchedAt: new Date().toISOString(), offers, source: 'live' };
}
