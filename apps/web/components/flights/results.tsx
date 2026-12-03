import type { FlightSearchResult, FlightOffer } from '@gg/tripjack';
import { Pill } from '@/components/ui/pill';
import { EmptyState } from '@/components/ui/empty-state';
import { Pass, PassMain, PassStub, Perforation } from '@/components/ui/pass';
import { Plane, Luggage } from 'lucide-react';
import { SelectFlightButton, type FlightLegKind } from './select-flight-button';
import { OfferSort } from './offer-sort';
import { SearchPrice, SearchPriceLabel, PriceViewToggle } from '@/components/search/price-view';
import type { CabinClass } from '@/lib/itinerary/types';

/**
 * `planTrip` (default true): show "Plan a trip on this route" when not attaching to a trip. Off for
 * a round trip's return list and later multi-city flights, where that trip would start in the wrong city.
 */
export async function FlightResults({ result, returnTo, cabin, leg, planTrip = true }: { result: FlightSearchResult; returnTo?: string; cabin: CabinClass; leg?: FlightLegKind; planTrip?: boolean }) {
  if (!result.offers.length) {
    return <EmptyState icon={<Plane className="w-5 h-5" />} title="No fares on this route and date" body="Try the day before or after, or switch to a nearby airport." />;
  }
  const sample = result.source !== 'live';
  const rows = result.offers.map((offer, i) => ({
    id: offer.priceId || `offer-${i}`,
    totalPaise: offer.fare.totalPaise,
    durationMin: doorToDoorMin(offer),
    departAt: offer.segments[0]?.departureAt ?? '',
    stops: offer.segments.length - 1,
    refundable: offer.refundable,
    card: <OfferPass offer={offer} returnTo={returnTo} cabin={cabin} leg={leg} sample={sample} planTrip={planTrip} />,
  }));
  return (
    <OfferSort rows={rows}>
      {returnTo && <Pill variant="info">Attaching {leg === 'return' ? 'return leg' : 'outbound leg'}</Pill>}
      <PriceViewToggle />
    </OfferSort>
  );
}

/** Door to door: flying time plus every connection. */
function doorToDoorMin(offer: Pick<FlightOffer, 'segments'>) {
  return offer.segments.reduce((sum, s) => sum + s.durationMin, 0) + layoversOf(offer).reduce((sum, l) => sum + l.min, 0);
}

/** Connection airport and waiting time between consecutive segments. Times are local to that airport. */
export function layoversOf(offer: Pick<FlightOffer, 'segments'>): Array<{ at: string; min: number }> {
  return offer.segments.slice(1).flatMap((s, i) => {
    const min = Math.round((Date.parse(s.departureAt) - Date.parse(offer.segments[i]!.arrivalAt)) / 60000);
    return Number.isFinite(min) ? [{ at: s.departureAirport.code, min: Math.max(0, min) }] : [];
  });
}

function OfferPass({ offer, returnTo, cabin, leg, sample, planTrip }: { offer: FlightOffer; returnTo?: string; cabin: CabinClass; leg?: FlightLegKind; sample: boolean; planTrip: boolean }) {
  const first = offer.segments[0]!;
  const travellers = offer.fare.travellers ?? 1;
  return (
    <Pass className="lift">
      <PassMain>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <span className="w-5 inline-flex justify-center flex-shrink-0 text-[rgb(var(--text-tertiary))]"><Plane className="w-4 h-4" /></span>
          <span className="font-bold text-ink text-[14px]">{first.airlineName}</span>
          <span className="font-mono text-[12px] text-[rgb(var(--text-secondary))] tnum">{[...offer.segments, ...(offer.returnSegments ?? [])].map((s) => `${s.airlineCode} ${s.flightNumber}`).join(' · ')}</span>
          <span className="ml-auto flex items-center gap-1.5">
            {offer.fareType && offer.fareType !== 'REGULAR' && <Pill>{fareFamily(offer.fareType)}</Pill>}
            {offer.refundable ? <Pill variant="success">Refundable</Pill> : <Pill>Non-refundable</Pill>}
            {first.isLcc && <Pill>LCC</Pill>}
            {sample && <Pill variant="warning">Sample fare</Pill>}
          </span>
        </div>
        <Route segments={offer.segments} />
        {offer.returnSegments && <div className="mt-4 pt-4 border-t border-dashed border-border-subtle"><p className="label">Way back</p><Route segments={offer.returnSegments} /></div>}
        {offer.baggage && <p className="mt-3 inline-flex items-center gap-1.5 text-[12px] text-[rgb(var(--text-secondary))]"><Luggage className="w-3.5 h-3.5" />{offer.baggage}</p>}
      </PassMain>
      <Perforation />
      <PassStub>
        <div className="label"><SearchPriceLabel product="FLIGHT" net="Net fare" /> · {offer.returnSegments ? 'return · ' : ''}{travellers} traveller{travellers !== 1 ? 's' : ''}</div>
        <div className="money text-[24px] text-ink leading-none"><SearchPrice paise={offer.fare.totalPaise} product="FLIGHT" /></div>
        <div className="text-[12px] text-[rgb(var(--text-secondary))] mb-1">taxes included{travellers > 1 && offer.fare.perAdultPaise ? <> · <SearchPrice paise={offer.fare.perAdultPaise} product="FLIGHT" /> per adult</> : ''}</div>
        {sample
          ? <p className="mt-1 text-[12px] font-semibold text-amber-700">Sample fare: can&apos;t be added to a trip</p>
          : (returnTo || planTrip) && <SelectFlightButton offer={offer} returnTo={returnTo} cabin={cabin} leg={leg} />}
      </PassStub>
    </Pass>
  );
}

function Route({ segments }: { segments: FlightOffer['segments'] }) {
  const first = segments[0]!, last = segments[segments.length - 1]!;
  const layovers = layoversOf({ segments });
  const totalDuration = doorToDoorMin({ segments });
  const stops = segments.length - 1;
  return (
        <div className="mt-4 grid grid-cols-[1fr_minmax(120px,0.9fr)_1fr] items-center gap-4">
          <Endpoint label="Depart" when={first.departureAt} airport={first.departureAirport.code} city={first.departureAirport.city} terminal={first.departureAirport.terminal} />
          <div className="text-center">
            <div className="label">{minutesToHM(totalDuration)}</div>
            <div className="relative h-px bg-border my-2.5">
              <span className="absolute left-0 -top-[3px] w-[7px] h-[7px] rounded-full bg-ink" />
              <Plane className="absolute left-1/2 -translate-x-1/2 -top-[7px] w-3.5 h-3.5 text-crimson-700 bg-surface" />
              <span className="absolute right-0 -top-[3px] w-[7px] h-[7px] rounded-full bg-ink" />
            </div>
            <div className="text-[12px] font-semibold text-[rgb(var(--text-secondary))]">{stops === 0 ? 'Non-stop' : `${stops} stop${stops > 1 ? 's' : ''}`}</div>
            {layovers.length > 0 && <div className="text-[11.5px] text-[rgb(var(--text-secondary))] tnum">{layovers.map((l) => `${minutesToHM(l.min)} in ${l.at}`).join(' · ')}</div>}
          </div>
          <Endpoint label="Arrive" when={last.arrivalAt} airport={last.arrivalAirport.code} city={last.arrivalAirport.city} terminal={last.arrivalAirport.terminal} align="right" />
        </div>
  );
}

function Endpoint({ label, when, airport, city, terminal, align }: { label: string; when: string; airport: string; city?: string; terminal?: string; align?: 'right' }) {
  const t = when ? when.slice(11, 16) : '';
  const d = when ? new Date(when).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) : '';
  return (
    <div className={align === 'right' ? 'text-right' : ''}>
      <div className="label">{label}</div>
      <p className="mt-1 font-mono text-[26px] font-bold leading-none text-ink tnum">{t}</p>
      <p className="mt-1.5 text-[13.5px] font-bold text-ink">{airport}{city && <span className="text-[rgb(var(--text-secondary))] font-medium"> · {city}</span>}</p>
      <p className="text-[12px] text-[rgb(var(--text-secondary))] tnum">{d}{terminal && ` · T${terminal}`}</p>
    </div>
  );
}

/** "SPECIAL_RETURN" -> "Special return": the supplier's fare family, in words. */
function fareFamily(t: string) {
  const w = t.replace(/_/g, ' ').toLowerCase();
  return w.charAt(0).toUpperCase() + w.slice(1);
}

function minutesToHM(m: number) {
  const h = Math.floor(m / 60); const mm = m % 60;
  return `${h}h ${mm}m`;
}
