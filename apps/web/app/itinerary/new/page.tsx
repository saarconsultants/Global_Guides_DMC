'use client';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Input, Label } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { buildTripAction } from '@/app/actions/compose-itinerary';
import { loadItineraryByIdAction } from '@/app/actions/load-itinerary';
import { useItineraryStore } from '@/lib/itinerary/store';
import { toast } from '@/components/ui/toast';
import { formatTripDate, todayIST } from '@/lib/format';
import { findCity, findCityCodeByName, CITIES } from '@/lib/cities';
import { itineraryNetPaise } from '@/lib/itinerary/price';
import { cityInfo } from '@/lib/itinerary/mock-inventory';
import { decodeRooms } from '@/lib/hotels/occupancy';
import { HOTEL_HANDOFF_KEY } from '@/components/hotels/select-hotel-button';
import { FLIGHT_HANDOFF_KEY } from '@/components/flights/select-flight-button';
import type { IntakeForm, Itinerary, StarRating, Room, Hotel } from '@/lib/itinerary/types';
import { SortableDestinationRow } from '@/components/itinerary/sortable-destination-row';
import { AirportCombobox } from '@/components/flights/airport-combobox';
import { airportByIata } from '@/lib/airports';
import { COUNTRIES } from '@/lib/countries';
import { splitNights } from '@/lib/itinerary/display';
import { Sparkles, Plus, X, Calendar, Users, Star, Car } from 'lucide-react';
import { RouteCode } from '@/components/ui/pass';
import { Stepper } from '@/components/itinerary/stepper';
import { openDatePicker } from '@/lib/utils';
import { DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from '@dnd-kit/sortable';

interface DestRow { id: string; cityCode: string; nights: number }
let _idCounter = 0;
const newId = () => `d${++_idCounter}`;

export default function NewItineraryPage() {
  return <Suspense fallback={null}><NewItineraryForm /></Suspense>;
}

function NewItineraryForm() {
  const router = useRouter();
  const params = useSearchParams();
  const upsert = useItineraryStore((s) => s.upsert);
  const changeHotel = useItineraryStore((s) => s.changeHotel);
  // A hotel picked on /hotels, read once on arrival; it becomes the stay in its city once the trip is built.
  const [pendingHotel, setPendingHotel] = useState<{ cityCode: string; hotel: Hotel } | null>(null);
  const [pendingFlight, setPendingFlight] = useState<{ itineraryId: string; leg: string; selection: { segments: Array<{ fromIATA: string }> } } | null>(null);

  // Fixed ids for the first render — a module counter differs between the
  // server and the browser, which broke hydration of the drag-and-drop rows.
  const [destinations, setDestinations] = useState<DestRow[]>([
    { id: 'init-0', cityCode: 'PAR', nights: 3 },
    { id: 'init-1', cityCode: 'AMS', nights: 2 },
  ]);
  const [leavingFromCode, setLeavingFromCode] = useState('BOM');
  const [nationality, setNationality] = useState('IN');
  const [departureDate, setDepartureDate] = useState(defaultDate());
  const [rooms, setRooms] = useState<Room[]>([{ adults: 2, children: 0 }]);
  const [starRating, setStarRating] = useState<StarRating | undefined>(4);
  const [addTransfers, setAddTransfers] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // ?edit=<trip id>: change the dates, travellers or cities of a trip already in the builder.
  const editId = params.get('edit');
  const [editing, setEditing] = useState<Itinerary | null>(null);

  useEffect(() => {
    if (!editId) return;
    let cancelled = false;
    const fill = (it: Itinerary) => {
      if (cancelled) return;
      setEditing(it);
      const i = it.intake;
      setDestinations(i.destinations.map((d) => ({ id: newId(), cityCode: d.cityCode, nights: d.nights })));
      const from = i.leavingFromCode || findCityCodeByName(i.leavingFromName) || '';
      if (from) setLeavingFromCode(from);
      if (i.nationality) setNationality(i.nationality);
      setDepartureDate(i.departureDate < todayIST() ? todayIST() : i.departureDate);
      setRooms(i.rooms.map((r) => ({ ...r })));
      setStarRating(i.starRating);
      setAddTransfers(i.addTransfers !== false);
    };
    const inStore = useItineraryStore.getState().byId[editId];
    if (inStore) { fill(inStore); return; }
    try {
      const draft = sessionStorage.getItem(`gg-trip:${editId}`);
      if (draft) { fill(JSON.parse(draft)); return; }
    } catch { /* unreadable draft: load the saved proposal */ }
    loadItineraryByIdAction(editId).then((r) => { if (r.ok) fill(r.itinerary); }).catch(() => {});
    return () => { cancelled = true; };
  }, [editId]);

  // Arriving from the home-page pass (?ai=1&dest=&nights=&date=&adults=&from=):
  // prefill what we can and open the AI sheet straight away.
  const paramDefaults = useMemo(() => ({
    destinationsText: params.get('dest') || undefined,
    // "3" = nights in the first city; "3,2" (from Use this package) = nights per city.
    nightsList: (params.get('nights') ?? '').split(',').map((n) => parseInt(n, 10)),
    stars: params.get('stars'),
    departureDate: params.get('date') || undefined,
    originIATA: params.get('from') || undefined,
    adults: params.get('adults') ? parseInt(params.get('adults')!, 10) : undefined,
    children: params.get('children') ? parseInt(params.get('children')!, 10) : undefined,
    budget: params.get('budget') || undefined,
  }), [params]);
  useEffect(() => {
    if (editId) return;
    if (paramDefaults.stars === '3' || paramDefaults.stars === '4' || paramDefaults.stars === '5') setStarRating(Number(paramDefaults.stars) as StarRating);
    if (paramDefaults.departureDate) setDepartureDate(paramDefaults.departureDate);
    if (paramDefaults.originIATA) setLeavingFromCode(paramDefaults.originIATA);
    const occ = decodeRooms(params.get('occ'));
    if (occ) setRooms(occ);
    else if (paramDefaults.adults) {
      const kids = Math.min(4, Math.max(0, paramDefaults.children || 0));
      setRooms([{ adults: paramDefaults.adults, children: kids, childAges: Array.from({ length: kids }, () => 8) }]);
    }
    // The AI planner's hotel standard: standard = any star rating here.
    if (paramDefaults.budget) setStarRating(paramDefaults.budget === 'luxury' ? 5 : paramDefaults.budget === 'premium' ? 4 : undefined);
    try {
      const raw = sessionStorage.getItem(HOTEL_HANDOFF_KEY);
      sessionStorage.removeItem(HOTEL_HANDOFF_KEY);
      const p = raw ? JSON.parse(raw) : null;
      if (p?.hotel?.id && p.cityCode && p.cityCode === params.get('dest')) setPendingHotel(p);
      // A fare picked on /flights: kept only when this page was opened from it (same departure
      // airport), so an abandoned pick never lands in a later, unrelated trip.
      const rawF = sessionStorage.getItem(FLIGHT_HANDOFF_KEY);
      const f = rawF ? JSON.parse(rawF) : null;
      if (f?.itineraryId === 'new') {
        sessionStorage.removeItem(FLIGHT_HANDOFF_KEY);
        if (f.selection?.segments?.[0]?.fromIATA && f.selection.segments[0].fromIATA === params.get('from')) setPendingFlight(f);
      }
    } catch { /* unreadable: the builder picks a hotel; the flight is added from the trip */ }
    // Old links (?ai=1) go to the full-page AI planner.
    if (params.get('ai') === '1') { const q = new URLSearchParams(params); q.delete('ai'); router.replace(`/itinerary/ai?${q}`); return; }
    if (paramDefaults.destinationsText) {
      // Arriving from a hotel or flight result (?dest=PAR or ?dest=Paris):
      // start the trip with that city instead of the sample route.
      const ns = paramDefaults.nightsList;
      const picked: Array<{ code: string; n?: number }> = [];
      paramDefaults.destinationsText.split(',').forEach((t, k) => {
        const q = t.trim();
        if (!q) return;
        // City code, city name, or the airport a flight lands at (CDG → PAR, MLE → Maldives).
        const c = findCity(q)?.code ?? findCityCodeByName(q) ?? CITIES.find((x) => cityInfo(x.code).airportCode === q.toUpperCase())?.code;
        if (!c || picked.at(-1)?.code === c) return;   // the same city twice in a row is one stay
        picked.push({ code: c, n: ns.length > 1 ? ns[k] : undefined });
      });
      // One number for several cities is the trip's total: share it out, at least 1 night each.
      const split = ns.length === 1 && ns[0]! > 0 ? splitNights(ns[0]!, picked.length) : [];
      const rows: DestRow[] = picked.map((p, i) => {
        const n = p.n ?? split[i];
        return { id: newId(), cityCode: p.code, nights: n && n > 0 ? Math.min(n, 30) : i === 0 ? 3 : 2 };
      });
      if (rows.length) setDestinations(rows);
      else setError(`We could not match "${paramDefaults.destinationsText}" to a destination. Pick it below.`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function addDest() {
    setDestinations((d) => {
      const taken = new Set(d.map((x) => x.cityCode));
      const next = ['ROM','BCN','LON','DXB','BKK','SIN','MLE','ZRH','BER','LIS'].find((c) => !taken.has(c)) ?? 'PAR';
      return [...d, { id: newId(), cityCode: next, nights: 2 }];
    });
  }
  function removeDest(id: string) { setDestinations((d) => d.length > 1 ? d.filter((x) => x.id !== id) : d); }
  function updateDest(id: string, patch: Partial<DestRow>) { setDestinations((d) => d.map((x) => x.id === id ? { ...x, ...patch } : x)); }

  function onDragEnd(e: DragEndEvent) {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    setDestinations((items) => {
      const oldIndex = items.findIndex((i) => i.id === active.id);
      const newIndex = items.findIndex((i) => i.id === over.id);
      if (oldIndex < 0 || newIndex < 0) return items;
      return arrayMove(items, oldIndex, newIndex);
    });
  }

  function updateRoom(i: number, patch: Partial<Room>) { setRooms((rs) => rs.map((r, idx) => idx === i ? { ...r, ...patch } : r)); }
  function addRoom() { setRooms((rs) => rs.length < 5 ? [...rs, { adults: 1, children: 0, childAges: [] }] : rs); }
  function removeRoom(i: number) { setRooms((rs) => rs.length > 1 ? rs.filter((_, idx) => idx !== i) : rs); }

  const [composing, setComposing] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (destinations.length === 0) { setError('Please add at least one destination.'); return; }
    if (destinations.some((d, i) => i > 0 && d.cityCode === destinations[i - 1]!.cityCode)) { setError('The same city is listed twice in a row. Add the nights to one of them instead.'); return; }
    if (!departureDate) { setError('Please pick a departure date.'); return; }
    const totalAdults = rooms.reduce((s, r) => s + r.adults, 0);
    if (totalAdults < 1) { setError('At least 1 adult required.'); return; }

    const intake: IntakeForm = {
      destinations: destinations.map((d) => {
        const c = findCity(d.cityCode);
        return { cityCode: d.cityCode, cityName: c?.name ?? d.cityCode, countryCode: c?.countryCode ?? '', nights: d.nights };
      }),
      leavingFromCode,
      leavingFromName: airportByIata(leavingFromCode)?.city ?? leavingFromCode,
      nationality, departureDate, rooms, starRating, addTransfers,
      // Started from a lead's page: the first save attaches the proposal to that lead.
      leadId: params.get('lead') || undefined,
    };
    setComposing(true);
    try {
      const r = await buildTripAction(intake, { templateId: !editId ? params.get('tpl') ?? undefined : undefined });
      if (!r.ok) { setError(r.error); setComposing(false); return; }
      let itin = r.itinerary;
      if (editing) {
        // Same trip, same saved proposal: keep its visa choices, and its flights only when the
        // date and the first and last cities are unchanged (otherwise the fares are for another trip).
        const ends = (x: IntakeForm) => `${x.departureDate}|${x.destinations[0]?.cityCode}|${x.destinations.at(-1)?.cityCode}`;
        itin = {
          ...itin, id: editing.id, proposal: editing.proposal,
          visa: itin.visa.map((v) => { const o = editing.visa.find((x) => x.countryCode === v.countryCode); return o ? { ...v, included: o.included, pricePaise: o.pricePaise } : v; }),
          flights: ends(editing.intake) === ends(intake) ? editing.flights : undefined,
        };
        itin.pricePaise = itineraryNetPaise(itin);
        itin.pricePerAdultPaise = Math.round(itin.pricePaise / (totalAdults || 1));
      }
      upsert(itin);
      if (itin.warnings?.length) toast.info('Live prices were slow', itin.warnings[0]);
      // Stops are by position (a city can appear twice): the hotel goes into the first stay in its city.
      const hotelStop = pendingHotel ? itin.destinations.findIndex((d) => d.cityCode === pendingHotel.cityCode) : -1;
      if (pendingHotel && hotelStop >= 0) changeHotel(itin.id, hotelStop, pendingHotel.hotel);
      try {
        // The fare picked on /flights now gets the new trip's id; the builder then attaches it.
        if (pendingFlight) sessionStorage.setItem(FLIGHT_HANDOFF_KEY, JSON.stringify({ ...pendingFlight, itineraryId: itin.id }));
      } catch { /* storage blocked: add the flight from the trip's Flights section */ }
      router.push(`/itinerary/${itin.id}/customize`);
    } catch (err: any) {
      console.error('[itinerary-new] compose failed', err);
      setError('We couldn\'t build this trip just now. Check your connection and try again.');
      setComposing(false);
    }
  }

  const totalNights = destinations.reduce((s, d) => s + d.nights, 0);

  const totalAdults = rooms.reduce((s, r) => s + r.adults, 0);
  const totalChildren = rooms.reduce((s, r) => s + (r.children ?? 0), 0);
  const codes = destinations.map((d) => d.cityCode);
  const departLabel = departureDate ? formatTripDate(departureDate) : '—';

  return (
    <div className="shell py-8 lg:py-10">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <Stepper step={1} />
          <h1 className="mt-3 text-[28px] leading-[1.1] font-extrabold tracking-[-0.02em] text-ink">{editing ? 'Change trip details' : 'Where are they going?'}</h1>
          <p className="mt-2 text-[14.5px] text-[rgb(var(--text-secondary))] max-w-xl">{editing
            ? `Change the cities, nights, dates or travellers${editing.proposal ? ` of ${editing.proposal.code}` : ''}. Hotels, transfers and activities are then picked and priced again.`
            : 'Cities and nights first. We fetch live rooms, transfers and a day-by-day plan; you tune it in the builder.'}</p>
        </div>
        <Button variant="outline" type="button" className="gap-1.5" onClick={() => router.push(`/itinerary/ai?${new URLSearchParams({
          dest: destinations.map((d) => d.cityCode).join(','),
          nights: String(destinations.reduce((n, d) => n + d.nights, 0)),
          date: departureDate, from: leavingFromCode,
          adults: String(totalAdults), children: String(totalChildren),
          budget: starRating === 5 ? 'luxury' : starRating === 4 ? 'premium' : 'standard',
          ...(params.get('lead') ? { lead: params.get('lead')! } : {}),
        })}`)}><Sparkles className="w-4 h-4" />Plan with AI</Button>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px] items-start">
        <form onSubmit={submit} className="rounded-lg bg-surface border border-border-subtle shadow-sm overflow-hidden">
          <section className="p-4 sm:p-5 lg:p-6">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <h2 className="text-[16px] font-extrabold text-ink">Destinations</h2>
              <p className="text-[12.5px] text-[rgb(var(--text-secondary))]">Drag to reorder</p>
            </div>
            <div className="mt-3">
              <DndContext id="trip-destinations" sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
                <SortableContext items={destinations.map((d) => d.id)} strategy={verticalListSortingStrategy}>
                  {destinations.map((d, i) => (
                    <SortableDestinationRow
                      key={d.id}
                      id={d.id}
                      index={i}
                      cityCode={d.cityCode}
                      nights={d.nights}
                      disabledCodes={[destinations[i - 1]?.cityCode, destinations[i + 1]?.cityCode].filter((c): c is string => !!c)}
                      onChangeCity={(c) => updateDest(d.id, { cityCode: c })}
                      onChangeNights={(n) => updateDest(d.id, { nights: n })}
                      onRemove={() => removeDest(d.id)}
                      canRemove={destinations.length > 1}
                    />
                  ))}
                </SortableContext>
              </DndContext>
            </div>
            <div className="mt-2 flex items-center justify-between">
              <button type="button" onClick={addDest} className="hit-area text-[13.5px] font-bold text-crimson-700 hover:underline cursor-pointer inline-flex items-center gap-1">
                <Plus className="w-3.5 h-3.5" />Add another city
              </button>
              <p className="text-[12.5px] text-[rgb(var(--text-secondary))] tnum">{destinations.length} {destinations.length === 1 ? 'city' : 'cities'} · {totalNights} night{totalNights !== 1 ? 's' : ''}</p>
            </div>
          </section>

          <div className="perf-x mx-5" />

          <section className="p-5 lg:p-6">
            <h2 className="text-[16px] font-extrabold text-ink mb-4">Trip details</h2>
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <AirportCombobox value={leavingFromCode} onChange={setLeavingFromCode} label="Leaving from" placeholder="City or airport" />
              </div>
              <div>
                <Label required htmlFor="trip-nationality">Nationality</Label>
                <select id="trip-nationality" value={nationality} onChange={(e) => setNationality(e.target.value)} className="control">
                  {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
                </select>
              </div>
              <div>
                <Label required>Leaving on</Label>
                <div className="relative h-11 rounded-md border border-border bg-surface px-3.5 flex items-center hover:border-border-strong focus-within:border-crimson-700 focus-within:ring-2 focus-within:ring-crimson-700/15 transition-colors">
                  <span className="font-mono text-[15px] font-bold text-ink tnum">{departLabel}</span>
                  <Calendar className="w-4 h-4 ml-auto text-[rgb(var(--text-tertiary))]" />
                  <input type="date" value={departureDate} onChange={(e) => setDepartureDate(e.target.value)} min={todayIST()} aria-label="Leaving on" onClick={openDatePicker} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" />
                </div>
              </div>
              <div>
                <Label>Hotel standard</Label>
                <select value={starRating ?? ''} onChange={(e) => setStarRating(e.target.value ? Number(e.target.value) as StarRating : undefined)} className="control">
                  <option value="">Any</option><option value="3">3 star</option><option value="4">4 star</option><option value="5">5 star</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <Label required>Travellers</Label>
                <div className="space-y-2">
                  {rooms.map((r, i) => (
                    <div key={i} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3.5 py-2.5 bg-surface-2 rounded-md border border-border-subtle">
                      <span className="label w-full sm:w-auto sm:mr-auto">Room {i + 1}</span>
                      <div className="flex items-center gap-2 text-sm">
                        <span className="text-[12px] font-semibold text-[rgb(var(--text-secondary))]">Adults</span>
                        <Stepper2 label={`adults, room ${i + 1}`} value={r.adults} min={1} onChange={(v) => updateRoom(i, { adults: v })} />
                      </div>
                      <div className="flex items-center gap-2 text-sm">
                        <span className="text-[12px] font-semibold text-[rgb(var(--text-secondary))]">Children</span>
                        <Stepper2 label={`children, room ${i + 1}`} value={r.children} min={0} max={4} onChange={(v) => updateRoom(i, { children: v, childAges: Array.from({ length: v }, (_, k) => r.childAges?.[k] ?? 8) })} />
                      </div>
                      {r.children > 0 && (
                        <div className="w-full flex flex-wrap items-center gap-2">
                          <span className="text-[12px] font-semibold text-[rgb(var(--text-secondary))]">Child ages at travel</span>
                          {Array.from({ length: r.children }, (_, k) => (
                            <select
                              key={k}
                              aria-label={`Room ${i + 1} child ${k + 1} age`}
                              value={r.childAges?.[k] ?? 8}
                              onChange={(e) => updateRoom(i, { childAges: Array.from({ length: r.children }, (_, m) => (m === k ? parseInt(e.target.value, 10) : r.childAges?.[m] ?? 8)) })}
                              className="h-9 rounded-md border border-border bg-surface px-2 text-[13px] font-semibold"
                            >
                              {Array.from({ length: 18 }, (_, age) => <option key={age} value={age}>{age === 0 ? 'Under 1' : `${age} yrs`}</option>)}
                            </select>
                          ))}
                        </div>
                      )}
                      <button type="button" onClick={() => removeRoom(i)} disabled={rooms.length <= 1} className="hit-area text-[rgb(var(--text-tertiary))] hover:text-danger-500 disabled:opacity-30 w-7 h-7 inline-flex items-center justify-center rounded-md ml-auto sm:ml-0" aria-label={`Remove room ${i + 1}`}>
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                  {rooms.length < 5 && <button type="button" onClick={addRoom} className="hit-area text-[13.5px] font-bold text-crimson-700 hover:underline cursor-pointer inline-flex items-center gap-1"><Plus className="w-3.5 h-3.5" />Add room</button>}
                </div>
              </div>
              <label className="sm:col-span-2 inline-flex items-center gap-2.5 text-[14px] font-semibold text-ink cursor-pointer select-none">
                <input type="checkbox" checked={addTransfers} onChange={(e) => setAddTransfers(e.target.checked)} className="w-4 h-4 rounded border-border accent-[#A8172E]" />
                Include private transfers between airport, hotels and cities
              </label>
            </div>
            {error && <div className="mt-4 rounded-md bg-danger-100 text-danger-500 px-3.5 py-2.5 text-sm font-semibold" role="alert">{error}</div>}
          </section>

          <div className="bg-surface-2 border-t-2 border-dashed border-border px-5 lg:px-6 py-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-[13px] text-[rgb(var(--text-secondary))] tnum"><span className="font-bold text-ink">{destinations.length} {destinations.length === 1 ? 'city' : 'cities'}</span> · {totalNights} nights · {totalAdults} adult{totalAdults !== 1 ? 's' : ''}{totalChildren ? ` · ${totalChildren} child${totalChildren !== 1 ? 'ren' : ''}` : ''} · from {leavingFromCode}</p>
            <Button type="submit" disabled={composing} size="lg" className="gap-2">{composing ? 'Fetching live rooms…' : editing ? 'Rebuild the trip' : 'Continue to builder'}</Button>
          </div>
        </form>

        {/* Live pass preview: the object being built, updating as they type. */}
        <aside className="lg:sticky lg:top-24">
          <div className="rounded-lg bg-surface border border-border-subtle shadow-sm overflow-hidden">
            <div className="bg-ink text-white px-5 py-4 flex items-center justify-between">
              <span className="label text-white/60">Trip pass · draft</span>
              <img src="/brand/ggdmc-logo-white.svg" alt="" className="h-5 w-auto opacity-90" />
            </div>
            <div className="px-5 py-4">
              <RouteCode codes={[leavingFromCode, ...codes]} />
              <ul className="mt-4 space-y-2.5">
                {destinations.map((d, i) => {
                  const c = findCity(d.cityCode);
                  return (
                    <li key={d.id} className="flex items-center gap-3">
                      <span className="w-6 h-6 rounded-[5px] bg-navy-50 text-navy-700 font-mono text-[11px] font-bold inline-flex items-center justify-center tnum">{i + 1}</span>
                      <span className="flex-1 min-w-0"><span className="block text-[14px] font-bold text-ink truncate">{c?.name ?? d.cityCode}</span><span className="block text-[12px] text-[rgb(var(--text-secondary))]">{c?.country ?? ''}</span></span>
                      <span className="font-mono text-[12.5px] font-bold text-ink tnum">{d.nights}N</span>
                    </li>
                  );
                })}
              </ul>
            </div>
            <div className="perf-x mx-4" />
            <div className="px-5 py-4 grid grid-cols-2 gap-3">
              <div><div className="label inline-flex items-center gap-1"><Calendar className="w-3 h-3" />Depart</div><div className="mt-1 font-mono text-[14px] font-bold text-ink tnum">{departLabel}</div></div>
              <div><div className="label inline-flex items-center gap-1"><Users className="w-3 h-3" />Travellers</div><div className="mt-1 text-[14px] font-bold text-ink tnum">{totalAdults} adult{totalAdults !== 1 ? 's' : ''}{totalChildren ? `, ${totalChildren} child` : ''}</div></div>
              <div><div className="label inline-flex items-center gap-1"><Star className="w-3 h-3" />Hotels</div><div className="mt-1 text-[14px] font-bold text-ink">{starRating ? `${starRating} star` : 'Any standard'}</div></div>
              <div><div className="label inline-flex items-center gap-1"><Car className="w-3 h-3" />Transfers</div><div className="mt-1 text-[14px] font-bold text-ink">{addTransfers ? 'Private, included' : 'Not included'}</div></div>
            </div>
            <div className="bg-surface-2 px-5 py-3 text-[12px] text-[rgb(var(--text-secondary))] border-t border-border-subtle">Prices appear in the builder once live rooms are fetched. Nothing is booked until you confirm.</div>
          </div>
        </aside>
      </div>

    </div>
  );
}

function Stepper2({ label, value, onChange, min = 0, max = 9 }: { label: string; value: number; onChange: (v: number) => void; min?: number; max?: number }) {
  return (
    <div className="inline-flex items-center bg-surface rounded-md border border-border overflow-hidden">
      <button type="button" onClick={() => onChange(Math.max(min, value - 1))} className="w-11 h-11 sm:w-8 sm:h-8 inline-flex items-center justify-center hover:bg-navy-50 cursor-pointer disabled:opacity-30 font-bold" disabled={value <= min} aria-label={`Fewer ${label}`}>−</button>
      <span className="w-7 text-center font-mono text-[13px] font-bold tnum" aria-live="polite" aria-label={`${value} ${label}`}>{value}</span>
      <button type="button" onClick={() => onChange(Math.min(max, value + 1))} className="w-11 h-11 sm:w-8 sm:h-8 inline-flex items-center justify-center hover:bg-navy-50 cursor-pointer disabled:opacity-30 font-bold" disabled={value >= max} aria-label={`More ${label}`}>+</button>
    </div>
  );
}

function defaultDate() {
  const d = new Date(`${todayIST()}T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1); return d.toISOString().slice(0, 10);
}
