'use client';
import { useState, useEffect, useRef } from 'react';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Pill } from '@/components/ui/pill';
import { Spinner } from '@/components/ui/spinner';
import { useMoney } from '@/components/providers/currency-provider';
import { hotelsForCity } from '@/lib/itinerary/mock-inventory';
import type { Hotel, StarRating, Room } from '@/lib/itinerary/types';
import { Star, Building2 } from 'lucide-react';
import { isLiveHotelId } from '@/lib/hotels/supplier';
import { CheckPriceButton } from '@/components/hotels/check-price';

interface Props {
  open: boolean;
  onClose: () => void;
  cityCode: string;
  cityName: string;
  currentHotelId?: string;
  onPick: (h: Hotel) => void;
  // New optional props: if passed, we hit Hotelbeds live. If missing, mock-only.
  checkIn?: string;
  checkOut?: string;
  rooms?: Room[];
}

type Source = 'live' | 'mock' | 'unsupported-city' | 'loading';

export function ChangeHotelModal({ open, onClose, cityCode, cityName, currentHotelId, onPick, checkIn, checkOut, rooms }: Props) {
  const money = useMoney();
  const [starFilter, setStarFilter] = useState<StarRating | undefined>(undefined);
  const [liveHotels, setLiveHotels] = useState<Hotel[]>([]);
  const [source, setSource] = useState<Source>('mock');
  const [warning, setWarning] = useState<string | undefined>();
  const [checked, setChecked] = useState<Record<string, Hotel>>({});

  const requestId = useRef(0);

  // Fetch from Hotelbeds when modal opens with date context
  useEffect(() => {
    if (!open || !checkIn || !checkOut || !rooms?.length) {
      // Don't reset on close — keep state so re-open doesn't flash empty.
      return;
    }
    const myReq = ++requestId.current;
    setSource('loading');
    setWarning(undefined);
    fetch('/api/search-hotels', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cityCode,
        checkIn: checkIn.slice(0, 10),
        checkOut: checkOut.slice(0, 10),
        rooms: rooms.map((r) => ({ adults: r.adults, children: r.children })),
        includeUnpriced: true,
      }),
    })
      .then((res) => res.json())
      .then((r) => {
        if (myReq !== requestId.current) return;
        if (!r.ok) {
          setSource('mock');
          console.error("[supplier-search]", r.error); setWarning(r.error);
          setLiveHotels([]);
          return;
        }
        setSource(r.source);
        if (r.warning) console.error("[supplier-search]", r.warning); setWarning(r.warning);
        setLiveHotels(r.hotels);
      })
      .catch((e) => {
        if (myReq !== requestId.current) return;
        setSource('mock');
        console.error("[supplier-search]", e); setWarning(String(e?.message ?? e));
        setLiveHotels([]);
      });
  }, [open, cityCode, checkIn, checkOut, rooms]);

  const mock = hotelsForCity(cityCode);
  // Live or sample, never both.
  const merged = source === 'live' ? liveHotels.map((h) => checked[h.id] ?? h) : mock;
  const filtered = starFilter ? merged.filter((h) => h.stars === starFilter) : merged;

  return (
    <Dialog open={open} onClose={onClose} title={`Change hotel in ${cityName}`} size="xl">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-[rgb(var(--text-secondary))] mr-2">Star rating:</span>
          {(['Any', 3, 4, 5] as const).map((opt) => {
            const active = opt === 'Any' ? starFilter === undefined : starFilter === opt;
            return (
              <button
                key={String(opt)}
                type="button"
                aria-pressed={active}
                aria-label={opt === 'Any' ? 'Any star rating' : `${opt} star`}
                onClick={() => setStarFilter(opt === 'Any' ? undefined : (opt as StarRating))}
                className={`px-3 h-11 sm:h-8 rounded-full text-xs font-medium border transition-colors cursor-pointer ${active ? 'bg-navy-900 text-white border-navy-900' : 'bg-surface text-navy-700 border-border hover:bg-navy-50'}`}
              >
                {opt === 'Any' ? 'Any' : `${opt}★`}
              </button>
            );
          })}
        </div>
        <SourceBadge source={source} liveCount={liveHotels.filter((h) => !h.needsPriceCheck).length} />
      </div>

      {warning && source !== 'live' && (
        <div className="rounded-md border border-warning-500/30 bg-amber-50 text-amber-700 px-3 py-2 text-xs mb-3">
          Live prices couldn&apos;t load. Try again in a minute. Showing sample prices for now.
        </div>
      )}

      <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-2">
        {source === 'loading' && (
          <div className="text-center py-12 text-sm text-[rgb(var(--text-secondary))]">
            <Spinner size="sm" className="inline mr-2" /> Searching live hotels in {cityName}…
          </div>
        )}
        {source !== 'loading' && filtered.map((h) => (
          <div key={h.id} className={`p-4 rounded-md border ${h.id === currentHotelId ? 'border-crimson-500 bg-crimson-50/40' : 'border-border-subtle bg-surface'}`}>
            <div className="flex items-start gap-4">
              <div className="relative w-28 h-24 rounded-md bg-surface-2 flex items-center justify-center flex-shrink-0 overflow-hidden text-[rgb(var(--text-tertiary))]">
                <Building2 className="w-7 h-7" />
                {h.thumb && (
                  <img src={h.thumb} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-cover" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1 text-amber-700 text-sm" role="img" aria-label={`${h.stars} star`}>{Array.from({ length: h.stars }).map((_, i) => <Star key={i} className="w-3.5 h-3.5 fill-amber-700" />)}</div>
                <h4 className="font-semibold text-ink mt-1 flex items-center gap-2 flex-wrap">
                  {h.name}
                  {isLiveHotelId(h.id) && <Pill variant="success">LIVE</Pill>}
                </h4>
                <p className="text-xs text-[rgb(var(--text-secondary))]">{h.address}</p>
                <div className="mt-2 flex items-center gap-2 text-xs flex-wrap">
                  {h.rating && <span className="inline-flex items-center px-2 py-0.5 rounded bg-crimson-700 text-white font-semibold">{h.rating.score}</span>}
                  {h.rating && <span className="text-[rgb(var(--text-secondary))]">{h.rating.label} · {h.rating.reviewCount} ratings</span>}
                  {h.refundable && <Pill variant="success">Refundable</Pill>}
                  <Pill variant="neutral">{h.mealPlan}</Pill>
                </div>
              </div>
              <div className="text-right flex-shrink-0">
                <p className="text-xs text-[rgb(var(--text-secondary))]">per night</p>
                {h.needsPriceCheck && checkIn && checkOut && rooms ? (
                  <>
                    <p className="text-sm font-semibold text-ink">Price not loaded</p>
                    {/* Room offers stay out of the trip: Unifystays booking looks them up again. */}
                    <CheckPriceButton hotel={h} stay={{ checkIn, checkOut, rooms }} className="mt-2" onPriced={({ roomOptions: _, ...p }) => setChecked((c) => ({ ...c, [h.id]: p }))} />
                  </>
                ) : (
                  <>
                    <p className="money text-lg text-ink">{money(h.pricePerNightPaise)}</p>
                    <Button size="sm" className="mt-2" onClick={() => { onPick(h); onClose(); }} disabled={h.id === currentHotelId || h.needsPriceCheck}>
                      {h.id === currentHotelId ? 'Selected' : 'Select'}
                    </Button>
                  </>
                )}
              </div>
            </div>
          </div>
        ))}
        {source !== 'loading' && filtered.length === 0 && <p className="text-sm text-[rgb(var(--text-secondary))] text-center py-12">No hotels in this band. Try a different star filter.</p>}
      </div>
    </Dialog>
  );
}

function SourceBadge({ source, liveCount }: { source: Source; liveCount: number }) {
  if (source === 'loading') return null;
  if (source === 'live') return <Pill variant="success">{liveCount} with live prices</Pill>;
  if (source === 'unsupported-city') return <Pill variant="warning">Sample prices — live rates aren&apos;t available for this city</Pill>;
  return <Pill variant="warning">Sample prices — live rates unavailable right now</Pill>;
}
