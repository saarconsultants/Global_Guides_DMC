'use client';
// "Add to a trip" on the Activities and Transfers pages: pick an open trip that fits, then the builder adds the item.
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { openTripsAction } from '@/app/actions/draft-trips';
import { StartTimePicker } from './start-time-picker';
import { ITEM_HANDOFF_KEY, type DayChoice, type PendingItem, type Slot, type TripChoice, type TripNeed } from '@/lib/itinerary/add-to-trip';
import { forTrip } from '@/lib/activities/format';
import { formatTripDate } from '@/lib/format';
import { statusLabel } from '@/lib/labels';
import type { Activity, Transfer } from '@/lib/itinerary/types';

type Item = { activity: Activity } | { transfer: Transfer };

export function AddToTripButton({ item, need, label, className = '' }: { item: Item; need: TripNeed; label: string; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" size="sm" className={className} onClick={() => setOpen(true)} aria-label={`Add ${label} to a trip`}>Add to a trip</Button>
      {open && <Picker item={item} need={need} label={label} onClose={() => setOpen(false)} />}
    </>
  );
}

function Picker({ item, need, label, onClose }: { item: Item; need: TripNeed; label: string; onClose: () => void }) {
  const router = useRouter();
  const [trips, setTrips] = useState<TripChoice[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [timing, setTiming] = useState<{ trip: TripChoice; day: DayChoice; slot: Slot } | null>(null);
  useEffect(() => {
    let live = true;
    openTripsAction(need).then((r) => { if (!live) return; if (r.ok) setTrips(r.trips); else setError(r.error); }).catch(() => { if (live) setError("Your trips couldn't load. Try again."); });
    return () => { live = false; };
    // Opened once per click: what is needed does not change while the dialog is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function send(p: PendingItem) {
    try { sessionStorage.setItem(ITEM_HANDOFF_KEY, JSON.stringify(p)); } catch { setError('Your browser blocked this step. Add it from the trip instead.'); return; }
    router.push(`/itinerary/${p.itineraryId}/customize` as any);
  }
  function pick(trip: TripChoice, day: DayChoice, slot?: Slot) {
    if ('transfer' in item) return send({ itineraryId: trip.id, dayNo: day.dayNo, transfer: item.transfer });
    if (item.activity.leamigo?.timed) return setTiming({ trip, day, slot: slot! });
    send({ itineraryId: trip.id, dayNo: day.dayNo, slot: slot!, activity: forTrip(item.activity) });
  }

  return (
    <Dialog open onClose={onClose} title={timing ? 'Choose a start time' : 'Add to a trip'} size="md">
      {timing && 'activity' in item ? (
        <StartTimePicker a={item.activity} date={timing.day.date} slot={timing.slot} onBack={() => setTiming(null)} onConfirm={(a) => send({ itineraryId: timing.trip.id, dayNo: timing.day.dayNo, slot: timing.slot, activity: forTrip(a) })} />
      ) : (
        <div className="space-y-3">
          <p className="text-sm font-bold text-ink break-words">{label}</p>
          {error && <p role="alert" className="text-sm text-danger-500">{error}</p>}
          {!trips && !error && <p role="status" className="py-6 text-center text-sm text-[rgb(var(--text-secondary))]"><Spinner size="sm" className="inline mr-2" />Finding trips that fit…</p>}
          {trips?.length === 0 && <p role="status" className="text-sm text-[rgb(var(--text-secondary))]">No open trip fits. This price is for {formatTripDate(need.date)} and {need.adults + need.children} traveller{need.adults + need.children !== 1 ? 's' : ''}, so the trip must have the same city, date and number of travellers{need.kind === 'arrival' || need.kind === 'departure' ? `, and this must be its ${need.kind} day` : ''}.</p>}
          {!!trips?.length && (
            <ul className="divide-y divide-border-subtle">
              {trips.map((t) => t.days.map((d) => (
                <li key={`${t.id}-${d.dayNo}`} className="py-3">
                  <p className="text-sm font-bold text-ink"><span className="font-mono">{t.code}</span>{t.customer ? ` · ${t.customer}` : ''}</p>
                  <p className="text-xs text-[rgb(var(--text-secondary))]">{t.name} · {statusLabel(t.status)} · Day {d.dayNo}, {formatTripDate(d.date)}</p>
                  {t.status === 'ACCEPTED' && <p className="text-xs text-amber-700">The customer already accepted this trip. Saving a change asks them to accept again.</p>}
                  <div className="mt-2 flex flex-wrap gap-2">
                    {'activity' in item
                      ? d.free.map((s) => <Button key={s} type="button" size="sm" variant="secondary" onClick={() => pick(t, d, s)} aria-label={`Add to ${t.code}, day ${d.dayNo}, ${s}`}>{s[0]!.toUpperCase() + s.slice(1)}</Button>)
                      : <Button type="button" size="sm" variant="secondary" onClick={() => pick(t, d)} aria-label={`Add to ${t.code}, day ${d.dayNo}`}>Add to day {d.dayNo}</Button>}
                  </div>
                </li>
              )))}
            </ul>
          )}
        </div>
      )}
    </Dialog>
  );
}
