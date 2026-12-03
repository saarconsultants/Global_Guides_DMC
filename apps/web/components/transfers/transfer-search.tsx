'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeftRight, Car } from 'lucide-react';
import { CitySearchCombobox } from '@/components/common/city-search-combobox';
import { AirportCodeCell } from '@/components/flights/airport-code-cell';
import { TransferSupplierDetails, TransferSupplierPhoto } from '@/components/itinerary/transfer-supplier-info';
import { useSearchMoney, PriceViewToggle, useSetSearchTrip } from '@/components/search/price-view';
import { HeroBand, HeroBar, HeroCell, HeroDate, HeroSubmit, HeroTab, HeroTabs, heroControl } from '@/components/ui/hero-search';
import { Pill } from '@/components/ui/pill';
import { AddToTripButton } from '@/components/itinerary/add-to-trip';
import { Spinner } from '@/components/ui/spinner';
import { airportByIata } from '@/lib/airports';
import { CITIES } from '@/lib/cities';
import { cityInfo } from '@/lib/itinerary/mock-inventory';
import type { Transfer, TransferVehicle } from '@/lib/itinerary/types';
import { formatDateShort, addDaysIso } from '@/lib/utils';
import { todayIST } from '@/lib/format';

type Mode = 'airport' | 'city' | 'rental';
type VehicleClass = 'ALL' | TransferVehicle;

const CITY_LIST = CITIES.map((c) => ({ code: c.code, name: c.name, country: c.country }));
const CLASSES: Array<{ key: VehicleClass; label: string }> = [
  { key: 'ALL', label: 'All' }, { key: 'SHARED', label: 'Shared' }, { key: 'PRIVATE', label: 'Private' }, { key: 'PRIVATE_PREMIUM', label: 'Premium' },
];
// India dates on both server and browser, so the first render matches and 'today' is never yesterday after midnight.
const inDays = (n: number) => addDaysIso(todayIST(), n);
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;
const code = (v: string | undefined, fallback: string) => (v && /^[A-Za-z0-9-]{2,12}$/.test(v) ? v.toUpperCase() : fallback);
const pick = (v: string | undefined, re: RegExp, fallback: string) => (v && re.test(v) ? v : fallback);

/** The search as kept in the address: refresh, Back and shared links show the same rides. */
export type TransferSearchParams = Partial<Record<'mode' | 'dir' | 'airport' | 'city' | 'from' | 'date' | 'time' | 'hours' | 'pax' | 'rt' | 'rdate' | 'rtime', string>>;
const classLabel = (v: TransferVehicle) => (v === 'PRIVATE_PREMIUM' ? 'Private Premium' : v === 'PRIVATE' ? 'Private' : 'Shared shuttle');

/** Browse live transfers and cars with driver. Booking happens from a trip, like activities. */
export function TransferSearch({ heroImg, defaults = {} }: { heroImg?: string | null; defaults?: TransferSearchParams }) {
  const { fmt: money, customer } = useSearchMoney('TRANSFER');
  const d = defaults;
  const [mode, setMode] = useState<Mode>(d.mode === 'city' || d.mode === 'rental' ? d.mode : 'airport');
  const [fromAirport, setFromAirport] = useState(d.dir !== 'to');
  const [airport, setAirport] = useState(code(d.airport, 'DEL'));
  const [city, setCity] = useState(code(d.city, 'DEL'));
  const [fromCity, setFromCity] = useState(code(d.from, 'AGR'));
  const [date, setDate] = useState(pick(d.date, ISO, inDays(30)));
  const [time, setTime] = useState(pick(d.time, TIME, '12:00'));
  const [hours, setHours] = useState(pick(d.hours, /^\d{1,2}$/, '8'));
  const [passengers, setPassengers] = useState(String(Math.min(16, Math.max(1, parseInt(d.pax ?? '2', 10) || 2))));
  const [roundTrip, setRoundTrip] = useState(d.rt === '1');
  const [returnDate, setReturnDate] = useState(pick(d.rdate, ISO, inDays(34)));
  const [returnTime, setReturnTime] = useState(pick(d.rtime, TIME, '18:00'));
  // What the shown results were searched for, so the labels don't change while the form is edited.
  const [searched, setSearched] = useState<{ roundTrip: boolean; returnDate: string; returnTime: string; date: string; city: string; fromCity: string; pax: number } | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'done' | 'error' | 'same-city'>('idle');
  const [results, setResults] = useState<Transfer[]>([]);
  const [vehicleClass, setVehicleClass] = useState<VehicleClass>('ALL');

  function pickCity(code: string) {
    setCity(code);
    // Most people want the city's own airport; they can still change it.
    if (mode === 'airport') setAirport(cityInfo(code).airportCode);
  }

  function search(e: React.FormEvent) {
    e.preventDefault();
    if (mode === 'city' && fromCity === city) { setState('same-city'); return; }
    const isReturn = roundTrip && mode !== 'rental';
    const q = new URLSearchParams({ mode, city, date, time, pax: passengers });
    if (mode === 'airport') { q.set('airport', airport); q.set('dir', fromAirport ? 'from' : 'to'); }
    if (mode === 'city') q.set('from', fromCity);
    if (mode === 'rental') q.set('hours', hours);
    if (isReturn) { q.set('rt', '1'); q.set('rdate', returnDate); q.set('rtime', returnTime); }
    window.history.replaceState(window.history.state, '', `/transfers?${q}`);
    void run();
  }

  // A search opened from the address (refresh, Back, a shared link) runs once on arrival.
  useEffect(() => {
    if (d.mode && d.city && !(mode === 'city' && fromCity === city)) void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setTrip = useSetSearchTrip();
  async function run() {
    setState('loading');
    setVehicleClass('ALL');
    setTrip({ codes: mode === 'city' ? [fromCity, city] : [city], date });
    const pax = parseInt(passengers, 10) || 1;
    const isReturn = roundTrip && mode !== 'rental';
    const back = isReturn ? { returnDate, returnTime } : {};
    setSearched({ roundTrip: isReturn, returnDate, returnTime, date, city, fromCity, pax });
    try {
      const r = mode === 'rental'
        ? await fetch('/api/search-rentals', { method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ cityCode: city, hotel: { name: `${cityInfo(city).name} centre` }, pickupDate: date, pickupTime: time, hours: parseInt(hours, 10), passengers: pax }) }).then((x) => x.json())
        : await fetch('/api/search-transfers', { method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(mode === 'city'
              ? { kind: 'inter-city', fromCityCode: fromCity, cityCode: city, pickupDate: date, pickupTime: time, adults: pax, ...back }
              : { kind: fromAirport ? 'arrival' : 'departure', airportCode: airport, airportName: airportByIata(airport)?.name, cityCode: city, pickupDate: date, pickupTime: time, adults: pax, ...back }) }).then((x) => x.json());
      // `failed`: a supplier errored or none is connected. That is not the same as "no rides".
      if (!r.ok || r.failed) { setState('error'); setResults([]); return; }
      setResults(r.rentals ?? r.alternatives ?? []);
      setState('done');
    } catch {
      setState('error');
      setResults([]);
    }
  }

  const shown = useMemo(() => (vehicleClass === 'ALL' ? results : results.filter((t) => t.vehicle === vehicleClass)), [results, vehicleClass]);
  const cityCell = (eyebrow: string, value: string, onChange: (c: string) => void) => (
    <HeroCell eyebrow={eyebrow} grow><CitySearchCombobox bare label={eyebrow} value={value} onChange={onChange} cities={CITY_LIST} placeholder="Search city" /></HeroCell>
  );
  const airportCell = <HeroCell eyebrow="Airport" grow><AirportCodeCell code={airport} onPick={setAirport} label="Airport" /></HeroCell>;

  return (
    <div className="pb-12">
      <form onSubmit={search}>
        <HeroBand title="Rides they can count on." subtitle="Live airport transfers, city-to-city rides and cars with a driver." img={heroImg}>
          <HeroTabs>
            <HeroTab active={mode === 'airport'} onClick={() => { setMode('airport'); setState('idle'); }}>Airport</HeroTab>
            <HeroTab active={mode === 'city'} onClick={() => { setMode('city'); setState('idle'); }}>City to city</HeroTab>
            <HeroTab active={mode === 'rental'} onClick={() => { setMode('rental'); setState('idle'); }}>Car with driver</HeroTab>
          </HeroTabs>
        </HeroBand>
        <HeroBar>
          {mode === 'airport' && (fromAirport ? <>{airportCell}{cityCell('To city centre', city, pickCity)}</> : <>{cityCell('From city centre', city, pickCity)}{airportCell}</>)}
          {mode === 'city' && <>{cityCell('From', fromCity, setFromCity)}{cityCell('To', city, setCity)}</>}
          {mode === 'rental' && cityCell('City', city, setCity)}
          <HeroCell eyebrow="Date"><HeroDate value={date} min={inDays(0)} onChange={setDate} label="Pickup date" sub="Pickup" /></HeroCell>
          <HeroCell eyebrow="Time" className="lg:flex-[0.7]">
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} required aria-label="Pickup time" className={heroControl} />
          </HeroCell>
          {mode === 'rental' && (
            <HeroCell eyebrow="Hours" className="lg:flex-[0.7]">
              <select value={hours} onChange={(e) => setHours(e.target.value)} className={heroControl} aria-label="Hours">
                {[4, 6, 8, 10, 12, 16, 24].map((h) => <option key={h} value={h}>{h} hours</option>)}
              </select>
            </HeroCell>
          )}
          <HeroCell eyebrow="Passengers" className="lg:flex-[0.8]">
            <select value={passengers} onChange={(e) => setPassengers(e.target.value)} className={heroControl} aria-label="Passengers">
              {Array.from({ length: 16 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </HeroCell>
          <HeroSubmit pending={state === 'loading'}>Search</HeroSubmit>
        </HeroBar>
        {mode !== 'rental' && (
          <div className="shell mt-3.5 flex flex-wrap items-center gap-2">
            {mode === 'airport' && (
              <button type="button" onClick={() => setFromAirport((v) => !v)} className="inline-flex items-center gap-1.5 min-h-9 rounded-md border border-border bg-surface px-3 text-[13px] font-semibold text-navy-700 hover:border-border-strong transition-colors">
                <ArrowLeftRight className="w-3.5 h-3.5" />{fromAirport ? 'Going to the airport instead' : 'Coming from the airport instead'}
              </button>
            )}
            <div role="group" aria-label="Journey" className="inline-flex rounded-md border border-border bg-surface p-0.5">
              {[{ v: false, l: 'One way' }, { v: true, l: 'Return' }].map((o) => (
                <button key={o.l} type="button" aria-pressed={roundTrip === o.v} onClick={() => setRoundTrip(o.v)}
                  className={`min-h-8 px-3 rounded-[5px] text-[13px] font-semibold transition-colors ${roundTrip === o.v ? 'bg-ink text-white' : 'text-ink-soft hover:text-ink'}`}>{o.l}</button>
              ))}
            </div>
            {roundTrip && (
              <>
                <label className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink-soft">Return
                  <input type="date" value={returnDate} min={date} onChange={(e) => setReturnDate(e.target.value)} required aria-label="Return date" className="h-9 rounded-md border border-border bg-surface px-2 text-[13px] text-ink" />
                </label>
                <input type="time" value={returnTime} onChange={(e) => setReturnTime(e.target.value)} required aria-label="Return time" className="h-9 rounded-md border border-border bg-surface px-2 text-[13px] text-ink" />
              </>
            )}
          </div>
        )}
      </form>

      <div className="shell pt-6 space-y-4">
        {state !== 'loading' && <p className="text-sm text-[rgb(var(--text-secondary))]">{state === 'idle' ? 'Search a route to see live prices. ' : ''}Airport rides here start or end in the city centre. For a ride to the hotel itself, add it from the trip.</p>}
        {state === 'same-city' && <p role="alert" className="rounded-md border border-warning-500/30 bg-amber-50 text-amber-700 px-3 py-2 text-sm">Pick two different cities.</p>}
        {state === 'loading' && <p role="status" className="py-10 text-center text-sm text-[rgb(var(--text-secondary))]"><Spinner size="sm" className="inline mr-2" />Searching live rides…</p>}
        {state === 'error' && <p role="alert" className="rounded-md border border-warning-500/30 bg-amber-50 text-amber-700 px-3 py-2 text-sm">Live prices couldn&apos;t load. Try again in a minute.</p>}
        {state === 'done' && results.length === 0 && (
          <p className="py-10 text-center text-sm text-[rgb(var(--text-secondary))]">No live rides for this route on {formatDateShort(searched?.date ?? date)}. Try another date or route.</p>
        )}
        {state === 'done' && results.length > 0 && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-2" role="group" aria-label="Vehicle class">
                {CLASSES.map((c) => {
                  const count = c.key === 'ALL' ? results.length : results.filter((t) => t.vehicle === c.key).length;
                  return (
                    <button key={c.key} type="button" aria-pressed={vehicleClass === c.key} onClick={() => setVehicleClass(c.key)}
                      className={`min-h-9 px-3 rounded-md border text-[13px] font-semibold transition-colors ${vehicleClass === c.key ? 'border-crimson-700 bg-crimson-50 text-crimson-700' : 'border-border bg-surface text-ink-soft hover:border-border-strong'}`}>
                      {c.label} <span className="tnum font-bold">{count}</span>
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <PriceViewToggle />
                <Pill variant="live">{results.length} with live prices{searched?.roundTrip ? ' · return trips' : ''}</Pill>
                <Link href={`/itinerary/new?${new URLSearchParams({ dest: city, date: searched?.date ?? date, adults: passengers })}` as any}
                  className="inline-flex items-center min-h-9 px-3 rounded-md border border-border bg-surface text-[13px] font-semibold text-ink hover:border-border-strong">Plan a trip to {cityInfo(city).name}</Link>
              </div>
            </div>
            {shown.length === 0 && <p className="py-8 text-center text-sm text-[rgb(var(--text-secondary))]">No {CLASSES.find((c) => c.key === vehicleClass)?.label.toLowerCase()} rides on this route right now.</p>}
            <ul className="space-y-3">
              {shown.map((t) => (
                <li key={t.id} className="p-4 rounded-lg border border-border-subtle bg-surface shadow-sm flex flex-wrap sm:flex-nowrap items-start justify-between gap-4">
                  <TransferSupplierPhoto info={t.supplierInfo} />
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-ink inline-flex items-center gap-2"><Car className="w-4 h-4 text-crimson-700" />{t.kind === 'rental' ? t.leamigoRental?.vehicleName : classLabel(t.vehicle)}</p>
                    <p className="text-xs text-[rgb(var(--text-secondary))] mt-0.5">{t.fromName} {searched?.roundTrip ? '⇄' : '→'} {t.toName}{searched?.roundTrip && t.kind !== 'rental' ? ` · back ${formatDateShort(searched.returnDate)}, ${searched.returnTime}` : ''}</p>
                    <TransferSupplierDetails info={t.supplierInfo} />
                  </div>
                  <div className="text-right shrink-0">
                    {customer && <p className="label">Customer price (est.)</p>}
                    <p className="money text-[17px] text-ink">{money(t.pricePaise)}</p>
                    {(t.leamigo || t.leamigoRental) && searched && (
                      <AddToTripButton className="mt-2" item={{ transfer: t }} label={t.kind === 'rental' ? `Car with driver in ${cityInfo(searched.city).name}` : `${t.fromName} to ${t.toName}`}
                        need={{ kind: t.kind, date: searched.date, cityCode: searched.city, fromCityCode: searched.fromCity, adults: searched.pax, children: 0, headsOnly: true }} />
                    )}
                    {searched?.roundTrip && t.kind !== 'rental' && <p className="text-[11px] text-[rgb(var(--text-secondary))] max-w-[160px]">both ways · quote only, book each way from the trip</p>}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
