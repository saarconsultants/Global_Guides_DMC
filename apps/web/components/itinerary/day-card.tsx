'use client';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Pill } from '@/components/ui/pill';
import { useMoney } from '@/components/providers/currency-provider';
import { toast } from '@/components/ui/toast';
import type { Day, Activity } from '@/lib/itinerary/types';
import { Bed, X, Plus, ChevronDown, Plane, Car, Pencil } from 'lucide-react';
import { Dialog } from '@/components/ui/dialog';
import { NARRATIVE_MAX } from '@/lib/itinerary/store';
import { AddActivityModal } from './add-activity-modal';
import { FlightDetailsModal } from './flight-details-modal';
import { AddTransferModal } from './add-transfer-modal';
import { AddRentalModal } from './add-rental-modal';
import { OwnItemDialog } from './own-item-dialog';
import type { OwnItem, Transfer } from '@/lib/itinerary/types';
import { formatWeekdayDate } from '@/lib/utils';
import { INDICATIVE_LABEL, isIndicativeActivity, isIndicativeTransfer, pickupBeforeFlight, vehicleLabel } from '@/lib/itinerary/display';

interface Props {
  day: Day;
  hotelNameForOvernight?: string;
  /** This city's hotel, even on the departure day (transfers start or end there). */
  hotelName?: string;
  dayText?: string;                   // the day's text as the customer sees it (corrected for removed transfers / meals)
  hotelAtlasCode?: string;            // HB-#### → #### for live transfer search
  hotelCoords?: { address?: string; latitude: number; longitude: number };  // supplier lat/lng → Leamigo
  airportCode?: string;
  airportName?: string;
  paxAdults?: number;
  paxChildren?: number;
  childAges?: number[];
  onSetActivity: (slot: 'morning'|'afternoon'|'evening', a: Activity | undefined) => void;
  onRemoveTransfer: (transferId: string) => void;
  onAddTransfer?: (transfer: Transfer) => void;
  onReplaceTransfer?: (oldId: string, transfer: Transfer) => void;
  onAddOwn?: (item: OwnItem) => void;
  onRemoveOwn?: (id: string) => void;
  onSetArrivalDetails?:   (details: { flightNumber: string; arrivalTime: string }) => void;
  onSetDepartureDetails?: (details: { flightNumber: string; departureTime: string }) => void;
  /** Lets the agent write the day's text in their own words. */
  onSetNarrative?: (text: string) => void;
  // Auto-fill values derived from the flight attached via Flights search.
  arrivalPrefill?:   { flightNumber: string; time: string };
  departurePrefill?: { flightNumber: string; time: string };
}

const heading = (d: Day) => {
  if (d.type === 'arrival')   return `Arrival in ${d.cityName}`;
  if (d.type === 'departure') return `Departure from ${d.cityName}`;
  if (d.type === 'transit')   return `Transfer from ${d.fromCityName ?? '—'} to ${d.cityName}`;
  return `Stay in ${d.cityName}`;
};

export function DayCard({ day, hotelNameForOvernight, hotelName, dayText = day.narrative, hotelAtlasCode, hotelCoords, airportCode, airportName, paxAdults, paxChildren, childAges, onSetActivity, onRemoveTransfer, onAddTransfer, onReplaceTransfer, onAddOwn, onRemoveOwn, onSetArrivalDetails, onSetDepartureDetails, onSetNarrative, arrivalPrefill, departurePrefill }: Props) {
  const money = useMoney();
  const [slotOpen, setSlotOpen] = useState<'morning'|'afternoon'|'evening' | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [flightOpen, setFlightOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [changing, setChanging] = useState<Transfer | undefined>();   // the transfer being swapped, if any
  const [rentalOpen, setRentalOpen] = useState(false);
  const [textOpen, setTextOpen] = useState(false);
  const [ownOpen, setOwnOpen] = useState(false);
  const [draft, setDraft] = useState('');

  // Does this day already have a transfer matching its type? Arrival/departure days
  // expect an airport transfer; if it was removed, surface a re-add button.
  const legKind = day.type === 'transit' ? 'inter-city' : day.type;
  const expectsTransfer = day.type === 'arrival' || day.type === 'departure' || day.type === 'transit';
  const hasAirportTransfer = day.inclusions.some(
    (inc) => inc.kind === 'transfer' && inc.transfer.kind === legKind,
  );
  const showAddTransfer = expectsTransfer && !hasAirportTransfer && !!onAddTransfer && (day.type === 'transit' ? !!day.fromCityCode : !!airportCode);

  // "Add activity" shows on every day that still has a free slot (arrival
  // days included); it opens the first empty slot. Transit days have no slots.
  const firstFreeSlot = day.type === 'transit' ? null : (['morning', 'afternoon', 'evening'] as const).find((s) => !day[s]) ?? null;
  const showRental = day.type === 'stay' && !!onAddTransfer;

  const missing = day.type === 'arrival' && !day.arrivalDetails ? 'Arrival information is missing'
                : day.type === 'departure' && !day.departureDetails ? 'Departure information is missing'
                : null;
  const points = missing ? 1 : 0;

  // The pickup time the flight needs, to catch a transfer that was priced for another time.
  const depPickup = day.type === 'departure' ? pickupBeforeFlight(day.departureDetails?.departureTime ?? departurePrefill?.time, day.date) : undefined;
  const expectedPickup = day.type === 'arrival' ? (day.arrivalDetails?.arrivalTime ?? arrivalPrefill?.time) : depPickup?.time;


  return (
    <>
      <article className="rounded-lg bg-surface border border-border-subtle shadow-sm overflow-hidden">
        <header className="flex items-start sm:items-center gap-4 px-5 pt-4 pb-3">
          <div className="w-14 shrink-0 rounded-md bg-ink text-white text-center py-1.5">
            <div className="label text-white/60">Day</div>
            <div className="font-mono text-[20px] font-bold leading-none tnum">{String(day.dayNo).padStart(2, '0')}</div>
          </div>
          <div className="min-w-0 flex-1 flex flex-col sm:flex-row sm:items-center gap-x-3 gap-y-1.5">
            <div className="min-w-0 flex-1">
              <p className="text-[16px] font-extrabold text-ink tracking-[-0.01em] leading-snug break-words">{heading(day)}</p>
              <p className="text-[12.5px] text-[rgb(var(--text-secondary))] tnum"><span className="font-mono">{formatWeekdayDate(day.date)}</span> · {day.cityName}</p>
            </div>
            {points > 0 && <span className="shrink-0 self-start sm:self-auto"><Pill variant="warning">{points} point{points !== 1 ? 's' : ''} to note</Pill></span>}
          </div>
        </header>

        <div className="px-5 pb-4">
          {missing && (
            <div className="rounded-md bg-amber-50 border border-amber-100 text-amber-900 px-3.5 py-2.5 text-sm flex flex-wrap items-center justify-between gap-2 mb-3">
              <span className="font-semibold">{missing}</span>
              <Button size="sm" variant="secondary" onClick={() => setFlightOpen(true)} className="gap-1.5">
                <Plane className="w-3.5 h-3.5" />Add {day.type === 'arrival' ? 'arrival' : 'departure'} details
              </Button>
            </div>
          )}
          {!missing && day.type === 'arrival' && day.arrivalDetails && (
            <div className="rounded-md bg-success-100 text-success-600 px-3.5 py-2.5 text-sm flex items-center justify-between mb-3">
              <span className="font-semibold inline-flex items-center gap-2"><Plane className="w-3.5 h-3.5" />Arriving on <span className="font-mono">{day.arrivalDetails.flightNumber}</span> at <span className="tnum">{day.arrivalDetails.arrivalTime}</span></span>
              <button onClick={() => setFlightOpen(true)} aria-label={`Edit arrival flight details, day ${day.dayNo}`} className="text-xs font-bold underline hover:no-underline">Edit</button>
            </div>
          )}
          {!missing && day.type === 'departure' && day.departureDetails && (
            <div className="rounded-md bg-success-100 text-success-600 px-3.5 py-2.5 text-sm flex items-center justify-between mb-3">
              <span className="font-semibold inline-flex items-center gap-2"><Plane className="w-3.5 h-3.5" />Departing on <span className="font-mono">{day.departureDetails.flightNumber}</span> at <span className="tnum">{day.departureDetails.departureTime}</span></span>
              <button onClick={() => setFlightOpen(true)} aria-label={`Edit departure flight details, day ${day.dayNo}`} className="text-xs font-bold underline hover:no-underline">Edit</button>
            </div>
          )}

          <p className={`text-[13.5px] text-[rgb(var(--text-secondary))] leading-relaxed ${expanded ? '' : 'line-clamp-2'}`}>{dayText}</p>
          <div className="mt-1 flex flex-wrap items-center gap-x-4">
            {dayText.length > 130 && (
              <button type="button" aria-expanded={expanded} className="hit-area text-xs font-bold text-crimson-700 hover:underline inline-flex items-center gap-1" onClick={() => setExpanded(!expanded)}>
                {expanded ? 'Show less' : 'Show more'} <ChevronDown className={`w-3 h-3 transition-transform ${expanded ? 'rotate-180' : ''}`} aria-hidden />
              </button>
            )}
            {onSetNarrative && (
              <button type="button" onClick={() => { setDraft(day.narrative); setTextOpen(true); }} aria-label={`Edit text, day ${day.dayNo}`} className="hit-area text-xs font-bold text-crimson-700 hover:underline inline-flex items-center gap-1">
                <Pencil className="w-3 h-3" aria-hidden />Edit text
              </button>
            )}
          </div>

          {/* Slots: filled cells and ghost cells share one geometry. */}
          {day.type !== 'transit' && (
            <div className="grid grid-cols-1 min-[400px]:grid-cols-3 gap-2 min-[400px]:gap-2.5 mt-4">
              {(['morning','afternoon','evening'] as const).map((s) => {
                const act = day[s];
                return (
                  <div key={s} className="relative">
                  <button
                    type="button"
                    onClick={() => setSlotOpen(s)}
                    aria-label={act ? `${s[0]!.toUpperCase() + s.slice(1)} activity, day ${day.dayNo}: ${act.leamigo?.startTime ? `${act.leamigo.startTime} ` : ''}${act.name}. Change` : `${s[0]!.toUpperCase() + s.slice(1)}, add activity, day ${day.dayNo}`}
                    className={`w-full text-left rounded-md px-3 ${act ? 'pr-9' : ''} py-2 min-[400px]:py-2.5 min-h-[44px] min-[400px]:min-h-[64px] flex items-baseline gap-3 min-[400px]:block transition-[color,background-color,border-color,transform] duration-150 ease-out active:scale-[0.97] cursor-pointer ${act ? 'border border-border-subtle bg-surface hover:border-crimson-300' : 'border-2 border-dashed border-border bg-surface-2/60 hover:border-crimson-300 hover:bg-crimson-50/40'}`}
                  >
                    <span className="label w-[72px] flex-shrink-0 min-[400px]:w-auto">{s}</span>
                    {act ? (
                      <>
                        <span className="min-[400px]:mt-1 block min-w-0 text-[13px] text-ink font-bold line-clamp-2 leading-snug">{act.leamigo?.startTime && <span className="font-mono text-crimson-700 mr-1">{act.leamigo.startTime}</span>}{act.name}</span>
                        <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[12px] text-[rgb(var(--text-secondary))]">
                          <span className="money">{money(act.pricePaise)}</span>
                          {isIndicativeActivity(act) && <Pill variant="warning">{INDICATIVE_LABEL}</Pill>}
                        </span>
                      </>
                    ) : (
                      <span className="min-[400px]:mt-1 flex items-center gap-1 text-[13px] text-crimson-700 font-bold"><Plus className="w-3.5 h-3.5" aria-hidden />Add</span>
                    )}
                  </button>
                  {act && (
                    <button type="button" onClick={() => onSetActivity(s, undefined)} aria-label={`Remove ${act.name}, day ${day.dayNo}`} className="absolute top-1.5 right-1.5 hit-area w-7 h-7 inline-flex items-center justify-center rounded-md text-[rgb(var(--text-tertiary))] hover:text-danger-500 hover:bg-danger-100"><X className="w-4 h-4" aria-hidden /></button>
                  )}
                  </div>
                );
              })}
            </div>
          )}

          {day.inclusions.length > 0 && (
            <ul className="mt-4 divide-y divide-dashed divide-border-subtle">
              {day.inclusions.map((inc, i) => {
                if (inc.kind === 'own') return (
                  <li key={inc.item.id} className="py-2.5 text-sm flex items-center gap-3">
                    <span className="w-5 inline-flex justify-center shrink-0 text-[rgb(var(--text-tertiary))]"><Plus className="w-4 h-4" aria-hidden /></span>
                    <span className="min-w-0 flex-1"><span className="block font-bold text-ink text-[13.5px] break-words">{inc.item.name}</span><span className="block text-[12px] text-[rgb(var(--text-secondary))]">Arranged by your agency. Not paid from the wallet.</span></span>
                    <span className="money text-[13.5px] text-ink">{money(inc.item.pricePaise)}</span>
                    {onRemoveOwn && <button type="button" onClick={() => onRemoveOwn(inc.item.id)} aria-label={`Remove ${inc.item.name}, day ${day.dayNo}`} className="hit-area w-7 h-7 inline-flex items-center justify-center rounded-md text-[rgb(var(--text-tertiary))] hover:text-danger-500 hover:bg-danger-100"><X className="w-4 h-4" aria-hidden /></button>}
                  </li>
                );
                if (inc.kind !== 'transfer') return null;
                const t = inc.transfer;
                const pickupOff = (t.kind === 'arrival' || t.kind === 'departure') && t.leamigo && expectedPickup && t.leamigo.pickupTime.slice(0, 5) !== expectedPickup;
                return (
                  <li key={t.id + i} className="py-2.5 text-sm">
                   {/* Phone: route on its own line (up to two lines), price and controls under it. */}
                   <div className="flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-1.5">
                    <span className="w-5 inline-flex justify-center shrink-0 text-[rgb(var(--text-tertiary))]"><Car className="w-4 h-4" aria-hidden /></span>
                    <span className="min-w-0 flex-1 basis-[calc(100%-2rem)] sm:basis-auto">
                      <span className="block font-bold text-ink text-[13.5px] line-clamp-2">{t.kind === 'rental' ? `Car with driver · ${t.leamigoRental?.hours ?? ''}h from ${t.fromName}` : <>{t.kind === 'arrival' ? 'Airport pickup' : t.kind === 'departure' ? 'Airport drop-off' : 'Inter-city transfer'} · {t.fromName} → {t.toName}</>}</span>
                      <span className="block text-[12px] text-[rgb(var(--text-secondary))] tnum">{t.kind === 'rental' ? `${t.leamigoRental?.vehicleName ?? 'Car'} · starts ${t.leamigoRental?.pickupTime ?? ''}` : `${vehicleLabel(t.vehicle)} · ${t.bagsAllowed} bags${t.leamigo?.extras?.length ? ` · With ${t.leamigo.extras.map((x) => x.name).join(', ')}` : ''}`}</span>
                    </span>
                    <span className="ml-8 sm:ml-0 flex flex-1 sm:flex-none items-center justify-end gap-3">
                    <span className="mr-auto sm:mr-0 sm:text-right">
                      <span className="money block text-[13.5px] text-ink">{money(t.pricePaise)}</span>
                      {isIndicativeTransfer(t) && <Pill variant="warning" className="mt-0.5">{INDICATIVE_LABEL}</Pill>}
                    </span>
                    {t.kind !== 'rental' && onReplaceTransfer && (
                      <button type="button" onClick={() => { setChanging(t); setTransferOpen(true); }} aria-label={`Change transfer ${t.fromName} to ${t.toName}`} className="min-h-7 hit-area px-1.5 text-[12.5px] font-bold text-crimson-700 hover:underline">Change</button>
                    )}
                    <button type="button" onClick={() => onRemoveTransfer(t.id)} className="hit-area w-7 h-7 inline-flex items-center justify-center rounded-md text-[rgb(var(--text-tertiary))] hover:text-danger-500 hover:bg-danger-100" aria-label={t.kind === 'rental' ? `Remove car with driver from ${t.fromName}` : `Remove transfer ${t.fromName} to ${t.toName}`}><X className="w-4 h-4" aria-hidden /></button>
                    </span>
                   </div>
                   {pickupOff && (
                     <p role="status" className="mt-2 ml-8 rounded-md bg-amber-50 border border-amber-100 text-amber-900 px-3 py-2 text-[12.5px] flex flex-wrap items-center justify-between gap-2">
                       <span>Priced for pickup at <span className="font-mono">{t.leamigo!.pickupTime.slice(0, 5)}</span>. The flight needs <span className="font-mono">{expectedPickup}</span>.</span>
                       {onReplaceTransfer && <button type="button" onClick={() => { setChanging(t); setTransferOpen(true); }} className="min-h-7 font-bold text-crimson-700 hover:underline">Re-price</button>}
                     </p>
                   )}
                  </li>
                );
              })}
            </ul>
          )}

          {day.type === 'transit' && !hasAirportTransfer && (
            <p className="mt-3 text-[12.5px] text-[rgb(var(--text-secondary))]">Travel from {day.fromCityName ?? 'the last city'} to {day.cityName} is not included. Add a transfer, or arrange a flight or train for your customer.</p>
          )}

          {hotelNameForOvernight && (
            <div className="mt-3 inline-flex items-center gap-1.5 text-[12.5px] font-semibold bg-surface-2 border border-border-subtle px-2.5 py-1 rounded-md text-navy-700">
              <Bed className="w-3.5 h-3.5" /> Overnight at {hotelNameForOvernight}
            </div>
          )}
        </div>

        {(firstFreeSlot || showRental || showAddTransfer || onAddOwn) && (
          <footer className="border-t-2 border-dashed border-border-subtle bg-surface-2/50 px-5 py-3 flex flex-wrap items-center gap-2">
            {firstFreeSlot && (
              <Button size="sm" variant="secondary" onClick={() => setSlotOpen(firstFreeSlot)} className="gap-1.5"><Plus className="w-3.5 h-3.5" />Add activity in {day.cityName}</Button>
            )}
            {onAddOwn && <Button size="sm" variant="secondary" onClick={() => setOwnOpen(true)} className="gap-1.5"><Plus className="w-3.5 h-3.5" />Your own item</Button>}
            {showRental && (
              <Button size="sm" variant="secondary" onClick={() => setRentalOpen(true)} className="gap-1.5"><Car className="w-3.5 h-3.5" />Car with driver</Button>
            )}
            {showAddTransfer && (
              <Button size="sm" variant="secondary" onClick={() => { setChanging(undefined); setTransferOpen(true); }} className="gap-1.5"><Car className="w-3.5 h-3.5" />Add {day.type === 'transit' ? 'inter-city' : day.type === 'arrival' ? 'arrival' : 'departure'} transfer</Button>
            )}
          </footer>
        )}
      </article>

      {ownOpen && onAddOwn && <OwnItemDialog dayNo={day.dayNo} onClose={() => setOwnOpen(false)} onAdd={onAddOwn} />}

      {slotOpen && (
        <AddActivityModal
          open={!!slotOpen}
          onClose={() => setSlotOpen(null)}
          cityCode={day.cityCode}
          cityName={day.cityName}
          slot={slotOpen}
          currentId={day[slotOpen]?.id}
          onPick={(a) => onSetActivity(slotOpen!, a)}
          onClear={() => onSetActivity(slotOpen!, undefined)}
          date={day.date}
          paxAdults={paxAdults}
          paxChildren={paxChildren}
          childAges={childAges}
        />
      )}

      {transferOpen && (day.type === 'arrival' || day.type === 'departure' || day.type === 'transit') && onAddTransfer && (
        <AddTransferModal
          open={transferOpen}
          onClose={() => setTransferOpen(false)}
          kind={day.type === 'transit' ? 'inter-city' : day.type}
          cityCode={day.cityCode}
          cityName={day.cityName}
          fromCityCode={day.fromCityCode}
          fromCityName={day.fromCityName}
          airportCode={airportCode}
          airportName={airportName}
          hotelAtlasCode={hotelAtlasCode}
          hotelName={hotelName}
          hotel={hotelCoords}
          pickupTime={expectedPickup}
          pickupDate={depPickup?.date ?? day.date}
          adults={paxAdults ?? 2}
          children={paxChildren ?? 0}
          current={changing}
          onPick={(t) => {
            if (changing && onReplaceTransfer) onReplaceTransfer(changing.id, t); else onAddTransfer(t);
            toast.success(changing ? 'Transfer changed' : 'Transfer added', `${vehicleLabel(t.vehicle)} selected.`);
          }}
        />
      )}

      {rentalOpen && onAddTransfer && (
        <AddRentalModal
          open={rentalOpen}
          onClose={() => setRentalOpen(false)}
          cityName={day.cityName}
          hotelName={hotelName ?? 'Hotel'}
          hotel={hotelCoords}
          cityCode={day.cityCode}
          date={day.date}
          passengers={(paxAdults ?? 2) + (paxChildren ?? 0)}
          onPick={(t) => { onAddTransfer(t); toast.success('Car with driver added', `${t.leamigoRental?.hours}h from ${t.leamigoRental?.pickupTime}.`); }}
        />
      )}

      {textOpen && onSetNarrative && (
        <Dialog open={textOpen} onClose={() => setTextOpen(false)} title={`Day ${day.dayNo} text`} size="md">
          <form onSubmit={(e) => { e.preventDefault(); if (!draft.trim()) return; onSetNarrative(draft); setTextOpen(false); toast.success(`Day ${day.dayNo} text updated`); }} className="space-y-3">
            <label htmlFor={`day-text-${day.dayNo}`} className="text-sm text-[rgb(var(--text-secondary))] block">Your customer sees this on the proposal and the PDF. Add meals, a guide or anything else you arrange yourself.</label>
            <textarea id={`day-text-${day.dayNo}`} value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={NARRATIVE_MAX} required rows={6} autoFocus
              className="w-full rounded-md border border-border bg-surface px-3.5 py-2.5 text-[15px] text-ink hover:border-border-strong focus:border-crimson-700 focus:outline-none focus:ring-2 focus:ring-crimson-700/15" />
            <p className="text-[11px] text-[rgb(var(--text-tertiary))] text-right tnum">{draft.length} / {NARRATIVE_MAX}</p>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setTextOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={!draft.trim()}>Save text</Button>
            </div>
          </form>
        </Dialog>
      )}

      {flightOpen && (day.type === 'arrival' || day.type === 'departure') && (
        <FlightDetailsModal
          open={flightOpen}
          onClose={() => setFlightOpen(false)}
          kind={day.type}
          cityName={day.cityName}
          initial={
            day.type === 'arrival'
              ? (day.arrivalDetails
                  ? { flightNumber: day.arrivalDetails.flightNumber, time: day.arrivalDetails.arrivalTime }
                  : arrivalPrefill)
              : (day.departureDetails
                  ? { flightNumber: day.departureDetails.flightNumber, time: day.departureDetails.departureTime }
                  : departurePrefill)
          }
          prefilled={
            day.type === 'arrival' ? (!day.arrivalDetails && !!arrivalPrefill)
                                   : (!day.departureDetails && !!departurePrefill)
          }
          onSave={({ flightNumber, time }) => {
            if (day.type === 'arrival') {
              onSetArrivalDetails?.({ flightNumber, arrivalTime: time });
              toast.success('Arrival details saved', 'Re-price the airport pickup if its time no longer matches the flight.');
            } else {
              onSetDepartureDetails?.({ flightNumber, departureTime: time });
              toast.success('Departure details saved', 'Re-price the airport drop-off if its time no longer matches the flight.');
            }
          }}
        />
      )}
    </>
  );
}
