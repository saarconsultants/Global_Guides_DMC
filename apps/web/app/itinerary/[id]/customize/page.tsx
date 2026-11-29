'use client';
import { use, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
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
import { useItineraryStore } from '@/lib/itinerary/store';
import { findCityCodeByName } from '@/lib/cities';
import { cityInfo } from '@/lib/itinerary/mock-inventory';
import { useMoney } from '@/components/providers/currency-provider';
import { saveProposalAction } from '@/app/actions/save-proposal';
import { loadItineraryByIdAction } from '@/app/actions/load-itinerary';
import { getTripMarkupPctAction } from '@/app/actions/trip-markup';
import { itineraryPriceBreakdown } from '@/lib/itinerary/price';
import { toast } from '@/components/ui/toast';
import { Plane, ShieldCheck, FileText, Check, Loader2, Plus } from 'lucide-react';
import { formatDateShort, formatDayMonth } from '@/lib/utils';
import { visaTitle, visaDetail, insuranceDetail } from '@/lib/itinerary/display';

export default function CustomizePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const money = useMoney();
  const itinerary = useItineraryStore((s) => s.byId[id]);
  const upsert = useItineraryStore((s) => s.upsert);
  const changeHotel = useItineraryStore((s) => s.changeHotel);
  const removeHotel = useItineraryStore((s) => s.removeHotel);
  const restoreHotel = useItineraryStore((s) => s.restoreHotel);
  const setActivity = useItineraryStore((s) => s.setActivity);
  const removeInclusion = useItineraryStore((s) => s.removeInclusion);
  const toggleVisa = useItineraryStore((s) => s.toggleVisa);
  const toggleInsurance = useItineraryStore((s) => s.toggleInsurance);
  const setFlight = useItineraryStore((s) => s.setFlight);
  const setReturnFlight = useItineraryStore((s) => s.setReturnFlight);
  const addTransfer = useItineraryStore((s) => s.addTransfer);
  const setArrivalDetails = useItineraryStore((s) => s.setArrivalDetails);
  const setDepartureDetails = useItineraryStore((s) => s.setDepartureDetails);
  const [saveOpen, setSaveOpen] = useState(false);
  const [hydrating, setHydrating] = useState(false);
  const [hydrateFailed, setHydrateFailed] = useState(false);

  // Hydrate from DB if not in memory (page refresh, deep link from My Proposals, etc.)
  useEffect(() => {
    if (itinerary || hydrating || hydrateFailed) return;
    // A trip that was never saved lives only in this tab: bring its draft back after a refresh.
    if (id.startsWith('it_')) {
      try {
        const draft = sessionStorage.getItem(`gg-trip:${id}`);
        if (draft) { upsert(JSON.parse(draft)); return; }
      } catch { /* unreadable draft: fall through to not found */ }
    }
    setHydrating(true);
    loadItineraryByIdAction(id).then((r) => {
      if (r.ok) upsert(r.itinerary);
      else setHydrateFailed(true);
    }).finally(() => setHydrating(false));
  }, [id, itinerary, hydrating, hydrateFailed, upsert]);

  // Keep the unsaved draft in this tab, so a refresh doesn't lose the agent's work.
  useEffect(() => {
    if (!itinerary || !id.startsWith('it_')) return;
    try { sessionStorage.setItem(`gg-trip:${id}`, JSON.stringify(itinerary)); } catch { /* storage full or blocked */ }
  }, [itinerary, id]);

  // Pre-fill "Save as proposal" with the agency's own markup (Settings → Sales),
  // including any destination/season rules, instead of a fixed 15%.
  const [markupPct, setMarkupPct] = useState(15);
  const saved = itinerary?.proposal;
  const locked = saved?.status === 'BOOKED' || saved?.status === 'SUPERSEDED' || saved?.status === 'DECLINED';
  const markupKey = itinerary ? `${itinerary.destinations.map((d) => d.cityCode).join(',')}|${itinerary.intake.departureDate}|${itinerary.pricePaise}` : '';
  useEffect(() => {
    if (!itinerary) return;
    let cancelled = false;
    // Per-product markup (Settings → Sales) is blended over this trip's lines.
    getTripMarkupPctAction({ destinationCodes: itinerary.destinations.map((d) => d.cityCode), travelDate: itinerary.intake.departureDate, net: itineraryPriceBreakdown(itinerary) })
      .then((pct) => { if (!cancelled && Number.isFinite(pct)) setMarkupPct(pct); })
      .catch((e) => console.error('[customize] markup lookup failed', e));
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markupKey]);

  // Removing a flight or transfer is instant; offer a short-lived Undo that
  // puts back the trip exactly as it was.
  function removeWithUndo(title: string, remove: () => void) {
    const snapshot = useItineraryStore.getState().byId[id];
    remove();
    const tid = toast.show({
      variant: 'info',
      title,
      duration: 8000,
      action: { label: 'Undo', onClick: () => { if (snapshot) upsert(snapshot); toast.dismiss(tid); } },
    });
  }

  // Pick up a flight selection handed off from /flights via sessionStorage.
  // The handoff payload carries `leg: 'outbound' | 'return'` so we route to
  // the right store action.
  useEffect(() => {
    if (!itinerary) return;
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
        toast.success('Outbound flight attached', `${selection.segments[0].airlineName} · ${money(selection.totalPaise)} added.`);
      }
      sessionStorage.removeItem('gg-pending-flight');
    } catch (e) {
      console.error('flight handoff parse failed', e);
    }
  }, [itinerary, id, setFlight, setReturnFlight]);

  if (!itinerary && hydrateFailed) return (
    <div className="min-h-[60vh] flex items-center justify-center px-6">
      <div className="max-w-md text-center" role="alert">
        <h1 className="text-[20px] font-extrabold text-ink">We couldn&apos;t open this trip</h1>
        <p className="mt-2 text-sm text-[rgb(var(--text-secondary))]">It may have been deleted, or it was an unsaved trip from another tab or an earlier visit. Unsaved trips only stay in the tab they were built in.</p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <ButtonLink href="/proposals">Go to My proposals</ButtonLink>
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

  return (
    <div className="bg-canvas min-h-screen">
      {/* sticky stepper bar */}
      <div className="sticky top-16 z-20 bg-canvas/95 backdrop-blur border-b border-border-subtle">
        <div className="shell py-3 flex items-center justify-between gap-x-4 gap-y-2">
          <Stepper step={2} />
          <div className="text-right">
            <p className="hidden sm:block text-[12px] text-[rgb(var(--text-secondary))] tnum"><span className="font-mono">{formatDateShort(itinerary.intake.departureDate)}</span> · {totalNights} night{totalNights !== 1 ? 's' : ''} · {rooms} room{rooms !== 1 ? 's' : ''} · {adults} adult{adults !== 1 ? 's' : ''}</p>
            <p className="money text-[18px] text-ink leading-tight">{money(itinerary.pricePaise)}</p>
          </div>
        </div>
      </div>

      <h1 className="sr-only">Customize proposal</h1>
      <QuickNavRail />

      <div className="shell py-8 grid gap-6 lg:grid-cols-[1fr_360px]">
        {/* main column */}
        <div className="space-y-8 min-w-0">
          {/* Flights */}
          <section id="section-flights">
            <h2 className="text-[18px] font-extrabold text-ink tracking-[-0.01em] mb-3 flex items-center gap-2"><Plane className="w-4 h-4 text-crimson-700" />Flights</h2>
            <Card>
              <CardContent className="pt-5">
                {(() => {
                  const fromIATA = resolveOriginIATA(itinerary.intake.leavingFromCode, itinerary.intake.leavingFromName);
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
                  // Airline fares: under 2 = infant, 2-11 = child, 12+ = adult. Everyone is priced, not just the adults.
                  const ages = itinerary.intake.rooms.flatMap((r) => (r.childAges ?? []).slice(0, r.children));
                  const kids = itinerary.intake.rooms.reduce((s, r) => s + (r.children ?? 0), 0);
                  const infants = ages.filter((a) => a < 2).length;
                  const teens = ages.filter((a) => a >= 12).length;
                  const pax = `adults=${adults + teens}&children=${kids - infants - teens}&infants=${infants}`;
                  const outboundSearchHref = `/flights?from=${fromIATA}&to=${toIATA}&date=${itinerary.intake.departureDate}&${pax}&returnTo=${id}&leg=outbound`;
                  const returnSearchHref   = `/flights?from=${lastIATA}&to=${fromIATA}&date=${returnDate}&${pax}&returnTo=${id}&leg=return`;

                  if (!itinerary.flights) {
                    return (
                      <>
                        <p className="font-semibold text-ink text-sm mb-1">Add flights to my trip — {itinerary.intake.leavingFromName} to {firstDest?.cityName}</p>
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
                          onRemove={() => removeWithUndo('Outbound flight removed', () => setFlight(id, undefined))}
                        />
                      </div>

                      {itinerary.flights.return ? (
                        <div className="pt-4 border-t border-border-subtle">
                          <p className="label mb-2">Return · {lastDest?.cityName} → {itinerary.intake.leavingFromName}</p>
                          <SelectedFlightCard
                            flight={{ ...itinerary.flights.return }}
                            searchHref={returnSearchHref}
                            onRemove={() => removeWithUndo('Return flight removed', () => setReturnFlight(id, undefined))}
                          />
                        </div>
                      ) : (
                        <div className="pt-4 border-t border-border-subtle">
                          <p className="text-sm text-[rgb(var(--text-secondary))] mb-2">
                            <span className="font-semibold text-ink">Return flight not added yet</span> — {lastDest?.cityName} → {itinerary.intake.leavingFromName} on <span className="font-mono">{formatDateShort(returnDate)}</span>.
                          </p>
                          <ButtonLink href={returnSearchHref as any} variant="secondary" className="gap-1.5"><Plane className="w-4 h-4 -scale-x-100" />Add return flight</ButtonLink>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </CardContent>
            </Card>
          </section>

          {/* Stays per destination */}
          <section id="section-stays" className="scroll-mt-32">
            {itinerary.destinations.map((d) => (
              d.stay ? (
                <div key={d.cityCode} className="mb-6">
                  <StayCard
                    cityCode={d.cityCode}
                    cityName={d.cityName}
                    nights={d.nights}
                    stay={d.stay}
                    rooms={itinerary.intake.rooms}
                    onChange={(h) => { changeHotel(itinerary.id, d.cityCode, h); toast.success('Hotel changed', `Now staying at ${h.name} in ${d.cityName}.`); }}
                    onRemove={() => removeHotel(itinerary.id, d.cityCode)}
                    onRoomChange={(h) => { changeHotel(itinerary.id, d.cityCode, h); toast.success('Room changed', `${h.room.name}, ${h.mealPlan}.`); }}
                  />
                </div>
              ) : d.removedStay ? (
                <div key={d.cityCode} className="mb-6 rounded-lg border border-dashed border-border bg-surface px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm text-[rgb(var(--text-secondary))]">No hotel in <span className="font-bold text-ink">{d.cityName}</span>. {d.removedStay.hotel.name} was removed from this trip.</p>
                  <button type="button" onClick={() => restoreHotel(itinerary.id, d.cityCode)} className="min-h-11 text-sm font-bold text-crimson-700 hover:underline">Put it back</button>
                </div>
              ) : null
            ))}
          </section>

          {/* Day-by-day (transfers live on each day) */}
          <section id="section-days" className="scroll-mt-32">
            <h2 className="text-[18px] font-extrabold text-ink tracking-[-0.01em] mb-3">Day by day</h2>
            <div className="space-y-4">
              {itinerary.days.map((d) => {
                const hotel = itinerary.destinations.find((x) => x.cityCode === d.cityCode)?.stay?.hotel;
                const overnight = d.overnightAtHotelId && hotel ? hotel.name : undefined;
                return (
                  <DayCard
                    key={d.dayNo}
                    day={d}
                    hotelNameForOvernight={overnight}
                    hotelAtlasCode={hotel?.id.startsWith('HB-') ? hotel.id.replace('HB-', '') : undefined}
                    hotelCoords={typeof hotel?.latitude === 'number' && typeof hotel?.longitude === 'number' ? { address: hotel.address, latitude: hotel.latitude, longitude: hotel.longitude } : undefined}
                    airportCode={cityInfo(d.cityCode).airportCode}
                    airportName={cityInfo(d.cityCode).airportName}
                    paxAdults={itinerary.intake.rooms.reduce((s, r) => s + r.adults, 0)}
                    paxChildren={itinerary.intake.rooms.reduce((s, r) => s + (r.children ?? 0), 0)}
                    childAges={itinerary.intake.rooms.flatMap((r) => (r.childAges ?? []).slice(0, r.children ?? 0))}
                    onAddTransfer={(t) => { addTransfer(itinerary.id, d.dayNo, t); }}
                    onReplaceTransfer={(oldId, t) => { removeInclusion(itinerary.id, d.dayNo, oldId); addTransfer(itinerary.id, d.dayNo, t); }}
                    onSetActivity={(slot, a) => {
                      setActivity(itinerary.id, d.dayNo, slot, a);
                      if (a) toast.success(`Added "${a.name}" to Day ${d.dayNo} ${slot}`);
                    }}
                    onRemoveTransfer={(tid) => removeWithUndo('Transfer removed', () => removeInclusion(itinerary.id, d.dayNo, tid))}
                    onSetArrivalDetails={(details) => setArrivalDetails(itinerary.id, d.dayNo, details)}
                    onSetDepartureDetails={(details) => setDepartureDetails(itinerary.id, d.dayNo, details)}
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

          {/* Visa */}
          <section>
            <h2 className="text-[18px] font-extrabold text-ink tracking-[-0.01em] mb-3 flex items-center gap-2"><FileText className="w-4 h-4 text-crimson-700" />Visa</h2>
            <Card>
              <CardContent className="pt-5 space-y-3">
                {itinerary.visa.map((v) => (
                  <div key={v.countryCode} className="flex items-center justify-between gap-4 py-2">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-ink">{visaTitle(v.country)}</p>
                      <p className="text-xs text-[rgb(var(--text-secondary))] mt-0.5">{visaDetail(v.description)}</p>
                      <p className="text-xs text-[rgb(var(--text-secondary))] mt-0.5">{v.included ? 'Included in the trip' : 'Not included'}</p>
                    </div>
                    <AddToggle added={v.included} label={visaTitle(v.country)} onClick={() => toggleVisa(itinerary.id, v.countryCode, !v.included)} />
                  </div>
                ))}
                {itinerary.visa.length === 0 && <p className="text-sm text-[rgb(var(--text-secondary))]">Visa-free trip — nothing required.</p>}
              </CardContent>
            </Card>
          </section>

          {/* Insurance */}
          <section id="section-ins">
            <h2 className="text-[18px] font-extrabold text-ink tracking-[-0.01em] mb-3 flex items-center gap-2"><ShieldCheck className="w-4 h-4 text-crimson-700" />Travel insurance</h2>
            <Card>
              <CardContent className="pt-5 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-ink">Travel insurance</p>
                  <p className="text-xs text-[rgb(var(--text-secondary))] mt-0.5">{insuranceDetail(itinerary.insurance.description)}</p>
                  <p className="text-xs text-[rgb(var(--text-secondary))] mt-0.5">{itinerary.insurance.included ? <>Included in the trip{itinerary.insurance.pricePaise > 0 && <> · <span className="money">{money(itinerary.insurance.pricePaise)}</span></>}</> : 'Not included'}</p>
                </div>
                <AddToggle added={itinerary.insurance.included} label="Travel insurance" onClick={() => toggleInsurance(itinerary.id, !itinerary.insurance.included)} />
              </CardContent>
            </Card>
          </section>
        </div>

        {/* Sticky rails */}
        <aside id="section-price" aria-label="Price summary" className="space-y-4 order-first lg:order-none lg:sticky lg:top-[132px] self-start min-w-0">
          <PriceRail itinerary={itinerary} onSave={() => setSaveOpen(true)}
            saveLabel={saved ? `Save changes to ${saved.code}` : undefined}
            lockedNote={locked ? (saved!.status === 'BOOKED' ? 'This trip is booked. To quote a new one from it, use Copy on the Proposals page.' : 'This proposal is closed. Use Copy on the Proposals page to start a new one from it.') : undefined} />
          <TripSummaryRail itinerary={itinerary} />
        </aside>
      </div>

      <SaveProposalModal
        open={saveOpen}
        onClose={() => setSaveOpen(false)}
        defaultMarkupPct={saved ? saved.markupPct : markupPct}
        netPaise={itinerary.pricePaise}
        editing={saved}
        onSave={async ({ customer, markupPct }) => {
          const r = await saveProposalAction({ itinerary, customer, markupPct, proposalId: saved?.id });
          // Remember the proposal, so saving again updates it instead of creating another.
          if (r.ok) upsert({ ...itinerary, proposal: { id: r.id, code: r.code, status: saved?.status === 'ACCEPTED' ? 'SENT' : saved?.status ?? 'DRAFT', customerName: customer.name, customerEmail: customer.email, customerPhone: customer.phone, markupPct } });
          return r;
        }}
      />
    </div>
  );
}

// Visa and insurance rows share one verb: "Add", then "Added" with a tick.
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
function airport(cityCode: string) {
  // For now, leveraging IATA city codes 1:1. Fine for PAR/AMS/DXB/BKK/etc.
  return cityCode;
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
