'use client';
import { use, useEffect, useRef, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button, ButtonLink } from '@/components/ui/button';
import { Pill } from '@/components/ui/pill';
import { Stepper } from '@/components/itinerary/stepper';
import { QuickNavRail } from '@/components/itinerary/quick-nav-rail';
import { PriceRail } from '@/components/itinerary/price-rail';
import { TripSummaryRail } from '@/components/itinerary/trip-summary-rail';
import { StayCard } from '@/components/itinerary/stay-card';
import { DayCard } from '@/components/itinerary/day-card';
import { SaveProposalModal } from '@/components/itinerary/save-proposal-modal';
import { ChangeHotelModal } from '@/components/itinerary/change-hotel-modal';
import { useBuilderSettings } from '@/components/itinerary/builder-context';
import { useItineraryStore, transfersTiedToHotel } from '@/lib/itinerary/store';
import { itineraryPriceBreakdown, travellerCount } from '@/lib/itinerary/price';
import { resolveTripMarkup } from '@/lib/markup';
import { formatMoney } from '@/lib/money';
import type { Hotel, Itinerary } from '@/lib/itinerary/types';
import { findCityCodeByName } from '@/lib/cities';
import { cityInfo } from '@/lib/itinerary/mock-inventory';
import { CurrencyProvider, useCurrency, useMoney } from '@/components/providers/currency-provider';
import { ITEM_HANDOFF_KEY, type PendingItem } from '@/lib/itinerary/add-to-trip';
import { saveProposalAction } from '@/app/actions/save-proposal';
import { leadContactAction } from '@/app/actions/leads';
import { loadItineraryByIdAction } from '@/app/actions/load-itinerary';
import { duplicateProposalAction } from '@/app/actions/duplicate-proposal';
import { toast } from '@/components/ui/toast';
import { Plane, FileText, Check, Loader2, Plus, Pencil, Bed } from 'lucide-react';
import { formatDayMonth } from '@/lib/utils';
import { formatTripDate } from '@/lib/format';
import { visaTitle, visaDetail, indicativeCount, stopIndexOfDay, hotelOfDay, customerDayText } from '@/lib/itinerary/display';

// The trip as last loaded from or saved to the database, per id (module scope, so it survives the
// URL switching from a new trip's id to its proposal id). Anything else on screen is unsaved.
const savedTrips = new Map<string, Itinerary>();

export default function CustomizePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const settings = useBuilderSettings();
  const { currency, rate } = useCurrency();
  const plainMoney = useMoney();
  const itinerary = useItineraryStore((s) => s.byId[id]);
  const upsert = useItineraryStore((s) => s.upsert);
  const changeHotel = useItineraryStore((s) => s.changeHotel);
  const removeHotel = useItineraryStore((s) => s.removeHotel);
  const restoreHotel = useItineraryStore((s) => s.restoreHotel);
  const setActivity = useItineraryStore((s) => s.setActivity);
  const removeInclusion = useItineraryStore((s) => s.removeInclusion);
  const toggleVisa = useItineraryStore((s) => s.toggleVisa);
  const setFlight = useItineraryStore((s) => s.setFlight);
  const setReturnFlight = useItineraryStore((s) => s.setReturnFlight);
  const addTransfer = useItineraryStore((s) => s.addTransfer);
  const setArrivalDetails = useItineraryStore((s) => s.setArrivalDetails);
  const setDepartureDetails = useItineraryStore((s) => s.setDepartureDetails);
  const setNarrative = useItineraryStore((s) => s.setNarrative);
  const addOwnItem = useItineraryStore((s) => s.addOwnItem);
  const removeOwnItem = useItineraryStore((s) => s.removeOwnItem);
  const [saveOpen, setSaveOpen] = useState(false);
  // A first save gives the trip a proposal id; the address changes only when the share dialog closes,
  // because changing it while open re-renders the page and drops the dialog's share step.
  const movedTo = useRef<string | null>(null);
  const [hydrating, setHydrating] = useState(false);
  // Why the trip could not be opened: an unsaved trip from elsewhere, refused/missing, or the request failed.
  const [hydrateFailed, setHydrateFailed] = useState<null | 'unsaved' | 'denied' | 'network'>(null);
  const [addHotelFor, setAddHotelFor] = useState<number | null>(null);   // index of a hotel-less stop

  // Hydrate from DB if not in memory (page refresh, deep link from My Proposals, etc.)
  useEffect(() => {
    if (itinerary || hydrating || hydrateFailed) return;
    // Bring back this tab's unsaved edits after a refresh (for a saved proposal, only its own draft).
    try {
      const raw = sessionStorage.getItem(`gg-trip:${id}`);
      const draft = raw ? (JSON.parse(raw) as Itinerary) : null;
      if (draft && (id.startsWith('it_') || draft.proposal?.id === id)) { upsert(draft); return; }
    } catch { /* unreadable draft: load the saved version */ }
    if (id.startsWith('it_')) { setHydrateFailed('unsaved'); return; }
    setHydrating(true);
    loadItineraryByIdAction(id).then((r) => {
      if (r.ok) { savedTrips.set(id, r.itinerary); upsert(r.itinerary); }
      else setHydrateFailed('denied');
    }).catch(() => setHydrateFailed('network'))
      .finally(() => setHydrating(false));
  }, [id, itinerary, hydrating, hydrateFailed, upsert]);

  // A saved proposal already in memory may be out of date (the customer accepted it, or it was booked,
  // since it was opened): fetch it once per visit. Unsaved edits are kept; only the status etc. refresh.
  useEffect(() => {
    if (id.startsWith('it_') || !useItineraryStore.getState().byId[id]) return;
    let live = true;
    loadItineraryByIdAction(id).then((r) => {
      const now = useItineraryStore.getState().byId[id];
      if (!live || !r.ok || !now) return;
      if (now === savedTrips.get(id)) { savedTrips.set(id, r.itinerary); upsert(r.itinerary); }
      else upsert({ ...now, proposal: r.itinerary.proposal });
    }).catch(() => { /* offline: keep what is on screen */ });
    return () => { live = false; };
  }, [id, upsert]);

  // Keep unsaved edits in this tab, so a refresh doesn't lose the agent's work.
  const dirty = !!itinerary && itinerary !== savedTrips.get(id);
  useEffect(() => {
    if (!itinerary) return;
    try {
      if (dirty) sessionStorage.setItem(`gg-trip:${id}`, JSON.stringify(itinerary));
      else sessionStorage.removeItem(`gg-trip:${id}`);
    } catch { /* storage full or blocked */ }
  }, [itinerary, id, dirty]);

  // Warn before leaving with unsaved changes to a saved proposal (new trips are always "unsaved").
  const warnOnLeave = dirty && !!itinerary?.proposal;
  useEffect(() => {
    if (!warnOnLeave) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [warnOnLeave]);

  // Flights are switched off: a trip can't carry fares (they would be sample ones).
  useEffect(() => {
    if (!itinerary?.flights || settings.flightsOn) return;
    setFlight(id, undefined);
    toast.info('Flights removed', 'Flight booking is switched off, so flights can\u2019t be part of a trip.');
  }, [itinerary?.flights, settings.flightsOn, id, setFlight]);

  const saved = itinerary?.proposal;
  // A new trip started from a lead: fetch the lead's contact once, to fill the save dialog.
  const leadId = !saved ? itinerary?.intake.leadId : undefined;
  const [leadContact, setLeadContact] = useState<{ name: string; email: string; phone: string } | null>(null);
  useEffect(() => {
    if (!leadId) return;
    let live = true;
    leadContactAction(leadId).then((c) => { if (live) setLeadContact(c); }).catch(() => { /* the agent types the details */ });
    return () => { live = false; };
  }, [leadId]);
  const locked = saved?.status === 'BOOKED' || saved?.status === 'SUPERSEDED' || saved?.status === 'DECLINED';
  const lockedNote = !locked ? undefined : saved!.status === 'BOOKED'
    ? 'This trip is booked, so it can’t be changed. Copy it to quote a new trip from it.'
    : 'This proposal is closed, so it can’t be changed. Copy it to start a new one from it.';

  // The markup the agency's rules give this trip (lib/markup.ts precedence); a saved proposal keeps its own %.
  const quote = itinerary ? resolveTripMarkup(settings.markup, {
    lines: itineraryPriceBreakdown(itinerary),
    destinationCodes: itinerary.destinations.map((d) => d.cityCode),
    travelDate: itinerary.intake.departureDate,
    overridePct: settings.canViewCost && saved ? saved.markupPct : undefined,
  }) : null;
  const net = itinerary?.pricePaise ?? 0;
  const sellPaise = net + Number(quote?.markupPaise ?? 0n);
  // Counsellors' lines already arrive at the customer level; only a destination/season rule still moves them.
  const sellFactor = !settings.canViewCost && net > 0 ? sellPaise / net : 1;
  const money = (paise: number | bigint) => (sellFactor === 1 ? plainMoney(paise) : formatMoney(Math.round(Number(paise) * sellFactor), currency, rate));

  // Removing a flight or transfer is instant; offer a short-lived Undo that puts back only that
  // item (other edits made while the toast shows are kept).
  function removeWithUndo(title: string, remove: () => void, undo: () => void) {
    remove();
    const tid = toast.show({
      variant: 'info',
      title,
      duration: 8000,
      action: { label: 'Undo', onClick: () => { undo(); toast.dismiss(tid); } },
    });
  }

  // Pick up a flight selection handed off from /flights via sessionStorage.
  // The handoff payload carries `leg: 'outbound' | 'return'` so we route to
  // the right store action.
  useEffect(() => {
    if (!itinerary || locked) return;
    try {
      const raw = sessionStorage.getItem('gg-pending-flight');
      if (!raw) return;
      const { itineraryId, leg, selection } = JSON.parse(raw);
      if (itineraryId !== id) return;
      if (leg === 'return') {
        setReturnFlight(id, selection);
        toast.success('Return flight attached', `${selection.segments[0].airlineName} · ${money(selection.totalPaise)} added.`);
      } else {
        setFlight(id, selection);
        toast.success(selection.return ? 'Return ticket attached' : 'Outbound flight attached', `${selection.segments[0].airlineName} · ${money(selection.totalPaise)} added.`);
      }
      sessionStorage.removeItem('gg-pending-flight');
    } catch (e) {
      console.error('flight handoff parse failed', e);
    }
  }, [itinerary, id, locked, setFlight, setReturnFlight]);

  // An activity or ride picked on a search page ("Add to a trip"): put it on its day, once. Saving is up to the agent.
  useEffect(() => {
    if (!itinerary) return;
    try {
      const raw = sessionStorage.getItem(ITEM_HANDOFF_KEY);
      const item = raw ? (JSON.parse(raw) as PendingItem) : null;
      if (!item || item.itineraryId !== id) return;
      sessionStorage.removeItem(ITEM_HANDOFF_KEY);
      const day = itinerary.days.find((d) => d.dayNo === item.dayNo);
      if (locked || !day) { toast.error('Could not add it', 'This trip can no longer be changed, or the day was removed.'); return; }
      if ('activity' in item) {
        if (day[item.slot]) { toast.error('Could not add it', `The ${item.slot} of day ${item.dayNo} is already taken.`); return; }
        setActivity(id, item.dayNo, item.slot, item.activity);
      } else {
        // One airport or city-to-city ride a day: the new one takes the old one's place.
        const same = day.inclusions.find((i) => i.kind === 'transfer' && i.transfer.kind === item.transfer.kind && i.transfer.kind !== 'rental');
        if (same?.kind === 'transfer') removeInclusion(id, item.dayNo, same.transfer.id);
        addTransfer(id, item.dayNo, item.transfer);
      }
      toast.success(`Added to day ${item.dayNo}`, 'Save the trip to keep it.');
    } catch (e) { console.error('item handoff failed', e); }
  }, [itinerary, id, locked, setActivity, addTransfer, removeInclusion]);

  if (!itinerary && hydrateFailed) return (
    <div className="min-h-[60vh] flex items-center justify-center px-6">
      <div className="max-w-md text-center" role="alert">
        <h1 className="text-[20px] font-extrabold text-ink">We couldn&apos;t open this trip</h1>
        <p className="mt-2 text-sm text-[rgb(var(--text-secondary))]">
          {hydrateFailed === 'denied' ? 'This trip isn’t available to you. It may belong to a colleague or have been deleted. Ask your agency owner if you need it.'
            : hydrateFailed === 'unsaved' ? 'It was an unsaved trip from another tab or an earlier visit. Unsaved trips only stay in the tab they were built in.'
            : 'Check your connection and try again.'}
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {hydrateFailed === 'network' && <Button variant="secondary" onClick={() => setHydrateFailed(null)}>Try again</Button>}
          <ButtonLink href="/proposals">Go to Proposals</ButtonLink>
          <ButtonLink href="/itinerary/new" variant="secondary">New trip</ButtonLink>
        </div>
      </div>
    </div>
  );

  if (!itinerary) return (
    <div className="min-h-[60vh] flex items-center justify-center text-[rgb(var(--text-secondary))]">
      <span className="inline-flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Loading proposal…</span>
    </div>
  );

  const totalNights = itinerary.destinations.reduce((s, d) => s + d.nights, 0);
  const rooms = itinerary.intake.rooms.length;
  const adults = itinerary.intake.rooms.reduce((s, r) => s + r.adults, 0);
  // Flight search counts every traveller: 12+ fly as adults, 2-11 as children, under 2 as infants.
  const childAges = itinerary.intake.rooms.flatMap((r) => Array.from({ length: r.children ?? 0 }, (_, k) => r.childAges?.[k] ?? 8));
  const flightPax = `adults=${adults + childAges.filter((a) => a >= 12).length}&children=${childAges.filter((a) => a >= 2 && a < 12).length}&infants=${childAges.filter((a) => a < 2).length}`;
  const sampleCount = indicativeCount(itinerary);
  const visaFee = settings.visaFeePaise;
  const editHref = `/itinerary/new?edit=${encodeURIComponent(id)}`;

  function onHotelPicked(stop: number, cityName: string, h: Hotel, what: 'hotel' | 'room') {
    const cur = useItineraryStore.getState().byId[id];
    const dropped = cur && what === 'hotel' ? transfersTiedToHotel(cur, stop).length : 0;
    changeHotel(id, stop, h);
    if (what === 'room') toast.success('Room changed', `${h.room.name}, ${h.mealPlan}.`);
    else if (dropped) toast.info('Hotel changed', `${dropped} transfer${dropped !== 1 ? 's were' : ' was'} priced to the old hotel and ${dropped !== 1 ? 'were' : 'was'} removed. Add ${dropped !== 1 ? 'them' : 'it'} again from the day plan.`);
    else toast.success('Hotel changed', `Now staying at ${h.name} in ${cityName}.`);
  }
  const addHotelDest = addHotelFor !== null ? itinerary.destinations[addHotelFor] : undefined;
  const addHotelDates = (() => {
    const first = addHotelDest && itinerary.days.find((x) => stopIndexOfDay(itinerary, x) === addHotelFor);
    if (!addHotelDest || !first) return null;
    const ci = new Date(`${first.date}T14:00:00Z`);
    const co = new Date(ci); co.setUTCDate(co.getUTCDate() + addHotelDest.nights); co.setUTCHours(12, 0, 0, 0);
    return { checkIn: ci.toISOString(), checkOut: co.toISOString() };
  })();

  return (
    <>
    <CurrencyProvider currency={currency} rate={rate} scale={sellFactor}>
    <div className="bg-canvas min-h-screen">
      {/* sticky stepper bar */}
      <div className="sticky top-16 z-20 bg-canvas/95 backdrop-blur border-b border-border-subtle">
        <div className="shell py-3 flex items-center justify-between gap-x-4 gap-y-2">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Stepper step={2} editHref={locked ? undefined : editHref} />
            {/* On phones the "Trip details" step above is the link. */}
            {!locked && <ButtonLink href={editHref as any} size="sm" variant="ghost" className="hidden sm:inline-flex gap-1.5"><Pencil className="w-3.5 h-3.5" aria-hidden />Edit trip details</ButtonLink>}
          </div>
          <div className="text-right min-w-0">
            <p className="text-[12px] font-bold text-ink truncate"><span className="font-mono">{saved?.code ?? 'Unsaved trip'}</span>{saved?.customerName && saved.customerName !== 'Unknown customer' ? ` · ${saved.customerName}` : ''} · {itinerary.destinations.map((d) => d.cityName).join(' → ')}</p>
            <p className="hidden sm:block text-[12px] text-[rgb(var(--text-secondary))] tnum"><span className="font-mono">{formatTripDate(itinerary.intake.departureDate)}</span> · {totalNights} night{totalNights !== 1 ? 's' : ''} · {rooms} room{rooms !== 1 ? 's' : ''} · {travellerCount(itinerary)} traveller{travellerCount(itinerary) !== 1 ? 's' : ''}</p>
            <p className="flex items-center justify-end gap-2">
              {warnOnLeave && <Pill variant="warning">Unsaved changes</Pill>}
              <span className="money text-[18px] text-ink leading-tight">{money(itinerary.pricePaise)}</span>
              {!locked && <Button size="sm" className="lg:hidden" onClick={() => setSaveOpen(true)}>{saved ? 'Save changes' : 'Save'}</Button>}
            </p>
          </div>
        </div>
      </div>

      <h1 className="sr-only">Customize proposal</h1>
      <QuickNavRail flightsOn={settings.flightsOn} />

      {locked && (
        <div className="shell pt-6">
          <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 text-amber-900 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm font-semibold">{lockedNote}</p>
            <form action={duplicateProposalAction.bind(null, saved!.id)}><Button type="submit" size="sm" variant="secondary">Copy to a new proposal</Button></form>
          </div>
        </div>
      )}

      <div className="shell py-8 grid gap-6 lg:grid-cols-[1fr_360px]">
        {/* main column (a booked or closed proposal can't be changed, so it is shown but not editable) */}
        <div className={`space-y-8 min-w-0 ${locked ? 'opacity-60' : ''}`} inert={locked}>
          {/* Flights (only while flight booking is switched on) */}
          {settings.flightsOn && <section id="section-flights" className="scroll-mt-32">
            <h2 className="text-[18px] font-extrabold text-ink tracking-[-0.01em] mb-3 flex items-center gap-2"><Plane className="w-4 h-4 text-crimson-700" />Flights</h2>
            <Card>
              <CardContent className="pt-5">
                {(() => {
                  const fromIATA = resolveOriginIATA(itinerary.intake.leavingFromCode, itinerary.intake.leavingFromName);
                  // Template copies and older saves may not know the departure city.
                  const homeName = itinerary.intake.leavingFromName || 'home';
                  const lastDest = itinerary.destinations[itinerary.destinations.length - 1];
                  const firstDest = itinerary.destinations[0];
                  const toIATA   = airport(firstDest?.cityCode ?? '');
                  const lastIATA = airport(lastDest?.cityCode ?? '');
                  // Approximate return date = departure + total nights (good enough as a prefill)
                  const totalNightsLocal = itinerary.destinations.reduce((s, d) => s + d.nights, 0);
                  const returnDate = (() => {
                    const d = new Date(itinerary.intake.departureDate);
                    d.setDate(d.getDate() + totalNightsLocal);
                    return d.toISOString().slice(0, 10);
                  })();
                  const outboundSearchHref = `/flights?from=${fromIATA}&to=${toIATA}&date=${itinerary.intake.departureDate}&${flightPax}&rdate=${returnDate}&returnTo=${id}&leg=outbound`;
                  const returnSearchHref   = `/flights?from=${lastIATA}&to=${fromIATA}&date=${returnDate}&${flightPax}&returnTo=${id}&leg=return`;

                  if (!itinerary.flights) {
                    return (
                      <>
                        <p className="font-semibold text-ink text-sm mb-1">Add flights to my trip — {itinerary.intake.leavingFromName ? `${itinerary.intake.leavingFromName} to ` : 'to '}{firstDest?.cityName}</p>
                        <p className="text-crimson-700 text-sm mb-3">No flight included yet{!fromIATA && <span className="ml-1 text-[rgb(var(--text-secondary))]">(we'll let you type the origin airport on the next page)</span>}</p>
                        <ButtonLink href={outboundSearchHref as any} variant="secondary" className="gap-1.5"><Plane className="w-4 h-4" />Add outbound flight</ButtonLink>
                      </>
                    );
                  }

                  return (
                    <div className="space-y-4">
                      <div>
                        <p className="label mb-2">Outbound · {fromIATA || itinerary.intake.leavingFromName} → {firstDest?.cityName}</p>
                        <SelectedFlightCard
                          flight={itinerary.flights}
                          searchHref={outboundSearchHref}
                          onRemove={() => {
                            const prev = itinerary.flights;   // the return leg sits inside it, so it goes (and comes back) too
                            removeWithUndo(prev?.return ? 'Outbound and return flights removed' : 'Outbound flight removed', () => setFlight(id, undefined), () => setFlight(id, prev));
                          }}
                        />
                      </div>

                      {itinerary.flights.return ? (
                        <div className="pt-4 border-t border-border-subtle">
                          <p className="label mb-2">Return · {lastDest?.cityName} → {homeName}</p>
                          <SelectedFlightCard
                            flight={{ ...itinerary.flights.return }}
                            searchHref={returnSearchHref}
                            onRemove={() => { const prev = itinerary.flights?.return; if (prev?.bundled) { const all = itinerary.flights; removeWithUndo('Return ticket removed', () => setFlight(id, undefined), () => setFlight(id, all)); return; } removeWithUndo('Return flight removed', () => setReturnFlight(id, undefined), () => setReturnFlight(id, prev)); }}
                          />
                        </div>
                      ) : (
                        <div className="pt-4 border-t border-border-subtle">
                          <p className="text-sm text-[rgb(var(--text-secondary))] mb-2">
                            <span className="font-semibold text-ink">Return flight not added yet</span> — {lastDest?.cityName} → {homeName} on <span className="font-mono">{formatTripDate(returnDate)}</span>.
                          </p>
                          <ButtonLink href={returnSearchHref as any} variant="secondary" className="gap-1.5"><Plane className="w-4 h-4 -scale-x-100" />Add return flight</ButtonLink>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </CardContent>
            </Card>
          </section>}

          {/* Stays per destination */}
          <section id="section-stays" className="scroll-mt-32">
            <h2 className="sr-only">Stays</h2>
            {itinerary.destinations.map((d, stop) => (
              d.stay ? (
                <div key={`${stop}-${d.cityCode}`} className="mb-6">
                  <StayCard
                    cityCode={d.cityCode}
                    cityName={d.cityName}
                    nights={d.nights}
                    stay={d.stay}
                    rooms={itinerary.intake.rooms}
                    nationality={itinerary.intake.nationality}
                    onChange={(h) => onHotelPicked(stop, d.cityName, h, 'hotel')}
                    onRemove={() => removeHotel(itinerary.id, stop)}
                    onRoomChange={(h) => onHotelPicked(stop, d.cityName, h, 'room')}
                  />
                </div>
              ) : (
                <div key={`${stop}-${d.cityCode}`} className="mb-6 rounded-lg border border-dashed border-border bg-surface px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm text-[rgb(var(--text-secondary))] inline-flex items-start gap-2">
                    <Bed className="w-4 h-4 mt-0.5 shrink-0 text-crimson-700" aria-hidden />
                    <span>No hotel in <span className="font-bold text-ink">{d.cityName}</span> yet ({d.nights} night{d.nights !== 1 ? 's' : ''}).{d.removedStay ? ` ${d.removedStay.hotel.name} was removed from this trip.` : ' None could be priced for these dates.'}</span>
                  </p>
                  <div className="flex items-center gap-3">
                    {d.removedStay && <button type="button" onClick={() => restoreHotel(itinerary.id, stop)} className="min-h-11 text-sm font-bold text-crimson-700 hover:underline">Put it back</button>}
                    <Button size="sm" variant="secondary" onClick={() => setAddHotelFor(stop)} disabled={locked}>Choose hotel</Button>
                  </div>
                </div>
              )
            ))}
          </section>

          {/* Day-by-day (transfers live on each day) */}
          <section id="section-days" className="scroll-mt-32">
            <h2 className="text-[18px] font-extrabold text-ink tracking-[-0.01em] mb-3">Day by day</h2>
            <div className="space-y-4">
              {itinerary.days.map((d) => {
                const hotel = hotelOfDay(itinerary, d);
                const overnight = d.overnightAtHotelId && hotel ? hotel.name : undefined;
                return (
                  <DayCard
                    key={d.dayNo}
                    day={d}
                    hotelNameForOvernight={overnight}
                    hotelName={hotel?.name}
                    dayText={customerDayText(d, hotel)}
                    hotelAtlasCode={hotel?.id.startsWith('HB-') ? hotel.id.replace('HB-', '') : undefined}
                    hotelCoords={typeof hotel?.latitude === 'number' && typeof hotel?.longitude === 'number' ? { address: hotel.address, latitude: hotel.latitude, longitude: hotel.longitude } : undefined}
                    airportCode={cityInfo(d.cityCode).airportCode}
                    airportName={cityInfo(d.cityCode).airportName}
                    paxAdults={itinerary.intake.rooms.reduce((s, r) => s + r.adults, 0)}
                    paxChildren={itinerary.intake.rooms.reduce((s, r) => s + (r.children ?? 0), 0)}
                    childAges={itinerary.intake.rooms.flatMap((r) => (r.childAges ?? []).slice(0, r.children ?? 0))}
                    onAddTransfer={(t) => { addTransfer(itinerary.id, d.dayNo, t); }}
                    onReplaceTransfer={(oldId, t) => { removeInclusion(itinerary.id, d.dayNo, oldId); addTransfer(itinerary.id, d.dayNo, t); }}
                    onAddOwn={(item) => { addOwnItem(itinerary.id, d.dayNo, item); toast.success('Item added', `"${item.name}" is on day ${d.dayNo}.`); }}
                    onRemoveOwn={(oid) => {
                      const inc = d.inclusions.find((i) => i.kind === 'own' && i.item.id === oid);
                      removeWithUndo('Item removed', () => removeOwnItem(itinerary.id, d.dayNo, oid), () => { if (inc?.kind === 'own') addOwnItem(itinerary.id, d.dayNo, inc.item); });
                    }}
                    onSetActivity={(slot, a) => {
                      setActivity(itinerary.id, d.dayNo, slot, a);
                      if (a) toast.success(`Added "${a.name}" to Day ${d.dayNo} ${slot}`);
                    }}
                    onRemoveTransfer={(tid) => {
                      const inc = d.inclusions.find((i) => i.kind === 'transfer' && i.transfer.id === tid);
                      removeWithUndo('Transfer removed', () => removeInclusion(itinerary.id, d.dayNo, tid), () => { if (inc?.kind === 'transfer') addTransfer(itinerary.id, d.dayNo, inc.transfer); });
                    }}
                    onSetArrivalDetails={(details) => setArrivalDetails(itinerary.id, d.dayNo, details)}
                    onSetDepartureDetails={(details) => setDepartureDetails(itinerary.id, d.dayNo, details)}
                    onSetNarrative={(text) => setNarrative(itinerary.id, d.dayNo, text)}
                    arrivalPrefill={(() => {
                      const segs = itinerary.flights?.segments;
                      const seg = segs?.[segs.length - 1];
                      return seg ? { flightNumber: seg.flightNumber, time: toHHMM(seg.arrivalAt) } : undefined;
                    })()}
                    departurePrefill={(() => {
                      const seg = itinerary.flights?.return?.segments?.[0];
                      return seg ? { flightNumber: seg.flightNumber, time: toHHMM(seg.departureAt) } : undefined;
                    })()}
                  />
                );
              })}
            </div>
          </section>

          {/* Visa: information only unless the agency charges a visa fee (Settings) */}
          <section id="section-visa" className="scroll-mt-32">
            <h2 className="text-[18px] font-extrabold text-ink tracking-[-0.01em] mb-3 flex items-center gap-2"><FileText className="w-4 h-4 text-crimson-700" />Visa</h2>
            <Card>
              <CardContent className="pt-5 space-y-3">
                {itinerary.visa.map((v) => (
                  <div key={v.countryCode} className="flex items-center justify-between gap-4 py-2">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-ink">{visaTitle(v.country)}</p>
                      <p className="text-xs text-[rgb(var(--text-secondary))] mt-0.5">{visaDetail(v.description)}</p>
                      {visaFee > 0 && <p className="text-xs text-[rgb(var(--text-secondary))] mt-0.5">{v.included ? <>Visa service added · <span className="money">{money(visaFee * travellerCount(itinerary))}</span> for {travellerCount(itinerary)} traveller{travellerCount(itinerary) !== 1 ? 's' : ''}</> : 'Visa service not added'}</p>}
                    </div>
                    {visaFee > 0 && <AddToggle added={v.included} label={`${visaTitle(v.country)} service`} onClick={() => toggleVisa(itinerary.id, v.countryCode, !v.included, visaFee * travellerCount(itinerary))} />}
                  </div>
                ))}
                {itinerary.visa.length > 0 && visaFee <= 0 && <p className="text-xs text-[rgb(var(--text-secondary))]">For information only. No visa fee is added to this trip.</p>}
                {itinerary.visa.length === 0 && <p className="text-sm text-[rgb(var(--text-secondary))]">No visa needed for these destinations.</p>}
              </CardContent>
            </Card>
          </section>
        </div>

        {/* Sticky rails */}
        <aside id="section-price" aria-label="Price summary" className="space-y-4 order-first lg:order-none lg:sticky lg:top-[132px] self-start min-w-0">
          <PriceRail itinerary={itinerary} onSave={() => setSaveOpen(true)}
            canViewCost={settings.canViewCost} sellPaise={sellPaise} flightsOn={settings.flightsOn} sampleCount={sampleCount} visaPriced={visaFee > 0}
            saveLabel={saved ? `Save changes to ${saved.code}` : undefined}
            lockedNote={lockedNote} />
          {/* On phones the main column already lists the same flights, stays and days. */}
          <div className="hidden lg:block"><TripSummaryRail itinerary={itinerary} /></div>
        </aside>
      </div>

      {addHotelDest && addHotelDates && (
        <ChangeHotelModal
          open
          onClose={() => setAddHotelFor(null)}
          cityCode={addHotelDest.cityCode}
          cityName={addHotelDest.cityName}
          rooms={itinerary.intake.rooms}
          nationality={itinerary.intake.nationality}
          checkIn={addHotelDates.checkIn}
          checkOut={addHotelDates.checkOut}
          onPick={(h) => { onHotelPicked(addHotelFor!, addHotelDest.cityName, h, 'hotel'); setAddHotelFor(null); }}
        />
      )}
    </div>
    </CurrencyProvider>

      <SaveProposalModal
        open={saveOpen}
        onClose={() => {
          setSaveOpen(false);
          if (movedTo.current) { window.history.replaceState(null, '', `/itinerary/${movedTo.current}/customize`); movedTo.current = null; }
        }}
        defaultMarkupPct={quote?.pct ?? settings.markup.defaultPct}
        defaultMarkupPaise={Number(quote?.markupPaise ?? 0n)}
        netPaise={itinerary.pricePaise}
        canViewCost={settings.canViewCost}
        sampleCount={sampleCount}
        editing={saved}
        prefill={leadContact}
        onSave={async ({ customer, markupPct }) => {
          // Untouched markup: a saved proposal keeps its own %, a new one follows the agency's rules.
          const pct = markupPct ?? (settings.canViewCost && saved ? saved.markupPct : undefined);
          const r = await saveProposalAction({ itinerary, customer, markupPct: pct, proposalId: saved?.id });
          // Remember the proposal, so saving again updates it instead of creating another.
          if (r.ok) {
            const next: Itinerary = { ...itinerary, proposal: { id: r.id, code: r.code, status: r.status, customerName: customer.name, customerEmail: customer.email, customerPhone: customer.phone, markupPct: settings.canViewCost ? pct ?? quote?.pct ?? 0 : 0 } };
            savedTrips.set(id, next);
            upsert(next);
            try { sessionStorage.removeItem(`gg-trip:${id}`); } catch { /* storage blocked */ }
            if (id !== r.id) {
              // A new trip is now a saved proposal: give the page its proposal address, so a refresh reopens it.
              const moved = { ...next, id: r.id };
              savedTrips.set(r.id, moved);
              upsert(moved);
              movedTo.current = r.id;
            }
          }
          return r;
        }}
      />
    </>
  );
}

// Visa rows use one verb: "Add", then "Added" with a tick.
function AddToggle({ added, label, onClick }: { added: boolean; label: string; onClick: () => void }) {
  return (
    <Button size="sm" variant="secondary" onClick={onClick} aria-pressed={added} aria-label={added ? `Remove ${label}` : `Add ${label}`} className="shrink-0 gap-1">
      {added ? <><Check className="w-3.5 h-3.5 text-success-600" />Added</> : <><Plus className="w-3.5 h-3.5" />Add</>}
    </Button>
  );
}

// Pull a local HH:MM out of a flight segment timestamp (ISO or "…T14:30…").
function toHHMM(s?: string): string {
  if (!s) return '';
  const m = s.match(/T(\d{2}:\d{2})/);
  if (m) return m[1]!;
  const d = new Date(s);
  return isNaN(d.getTime()) ? '' : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
// The airport travellers fly into for a city (city codes like KYO or INL are not airports).
function airport(cityCode: string) {
  return cityCode ? cityInfo(cityCode).airportCode : '';
}

// Resolve origin IATA — prefer the explicit code from intake, then look up by city name.
function resolveOriginIATA(code: string, name: string) {
  if (code && code.length === 3) return code.toUpperCase();
  return findCityCodeByName(name) ?? '';
}

function SelectedFlightCard({ flight, searchHref, onRemove }: { flight: NonNullable<ReturnType<typeof useItineraryStore.getState>['byId'][string]>['flights']; searchHref: string; onRemove: () => void }) {
  const money = useMoney();
  if (!flight) return null;
  const first = flight.segments[0]!;
  const last  = flight.segments[flight.segments.length - 1]!;
  const stops = flight.segments.length - 1;
  const dep = first.departureAt; const arr = last.arrivalAt;
  const depT = dep.slice(11, 16); const arrT = arr.slice(11, 16);
  const depD = formatDayMonth(dep);
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <Pill variant="success" className="inline-flex items-center gap-1.5"><Check className="w-3 h-3" />Flight attached</Pill>
        <p className="money text-lg text-ink">{money(flight.totalPaise)}</p>
      </div>
      <div className="rounded-md border border-border-subtle bg-surface-2 p-4">
        <div className="flex items-center gap-3 mb-3">
          <div className="w-5 inline-flex justify-center flex-shrink-0 text-[rgb(var(--text-tertiary))]">
            <Plane className="w-4 h-4" />
          </div>
          <div className="flex-1">
            <p className="font-semibold text-ink text-sm">{first.airlineName}</p>
            <p className="text-xs text-[rgb(var(--text-secondary))] font-mono">{flight.segments.map((s) => `${s.airlineCode} ${s.flightNumber}`).join(' · ')} · {flight.cabin}</p>
          </div>
          <Pill variant={stops === 0 ? 'success' : 'neutral'}>{stops === 0 ? 'Non-stop' : `${stops} stop${stops > 1 ? 's' : ''}`}</Pill>
        </div>
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-4 text-sm">
          <div>
            <p className="text-xl font-bold text-ink font-mono">{depT}</p>
            <p className="text-xs font-semibold text-navy-700">{first.fromIATA}</p>
            <p className="text-[10px] font-mono text-[rgb(var(--text-secondary))]">{depD}</p>
          </div>
          <div className="text-center text-xs text-[rgb(var(--text-secondary))]">→</div>
          <div className="text-right">
            <p className="text-xl font-bold text-ink font-mono">{arrT}</p>
            <p className="text-xs font-semibold text-navy-700">{last.toIATA}</p>
            <p className="text-[10px] text-[rgb(var(--text-secondary))]">arrival</p>
          </div>
        </div>
      </div>
      <div className="flex items-center gap-2 pt-1">
        <ButtonLink href={searchHref as any} size="sm" variant="secondary">Change flight</ButtonLink>
        <Button size="sm" variant="ghost" onClick={onRemove} className="text-danger-500 hover:text-danger-500">Remove</Button>
      </div>
    </div>
  );
}
