'use client';
import { useState, useEffect, useRef } from 'react';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Pill } from '@/components/ui/pill';
import { Spinner } from '@/components/ui/spinner';
import { useMoney } from '@/components/providers/currency-provider';
import { hotelsForCity } from '@/lib/itinerary/mock-inventory';
import type { Hotel, StarRating, Room } from '@/lib/itinerary/types';
import { Star, Building2, Search } from 'lucide-react';
import { isLiveHotelId } from '@/lib/hotels/supplier';
import { CheckPriceButton } from '@/components/hotels/check-price';
import { useLatePrices, type LatePriceSearch } from '@/components/hotels/late-prices';
import { useBuilderSettings } from './builder-context';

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
  /** The travellers' nationality (ISO-2): suppliers price by it, so every search sends it. */
  nationality?: string;
}

type Source = 'live' | 'mock' | 'unsupported-city' | 'loading';

export function ChangeHotelModal({ open, onClose, cityCode, cityName, currentHotelId, onPick, checkIn, checkOut, rooms, nationality }: Props) {
  const money = useMoney();
  const [starFilter, setStarFilter] = useState<StarRating | undefined>(undefined);
  const [liveHotels, setLiveHotels] = useState<Hotel[]>([]);
  const [source, setSource] = useState<Source>('mock');
  const [warning, setWarning] = useState<string | undefined>();
  const [checked, setChecked] = useState<Record<string, Hotel>>({});
  const [lateSearch, setLateSearch] = useState<LatePriceSearch | undefined>();
  const late = useLatePrices(lateSearch);
  // Sample hotels priced by the server for this user; a counsellor never uses the browser's net sample list.
  const [sample, setSample] = useState<Hotel[] | undefined>();
  const { canViewCost } = useBuilderSettings();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'price' | 'stars'>('price');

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
    setSample(undefined);
    setLateSearch(undefined);
    fetch('/api/search-hotels', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cityCode,
        checkIn: checkIn.slice(0, 10),
        checkOut: checkOut.slice(0, 10),
        rooms,
        nationality,
        includeUnpriced: true,
        progressive: true,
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
        setSample(r.sample);
        if (r.pendingSearchIds?.length) setLateSearch({ searchIds: r.pendingSearchIds, checkIn: checkIn.slice(0, 10), checkOut: checkOut.slice(0, 10) });
      })
      .catch((e) => {
        if (myReq !== requestId.current) return;
        setSource('mock');
        console.error("[supplier-search]", e); setWarning(String(e?.message ?? e));
        setLiveHotels([]);
      });
  }, [open, cityCode, checkIn, checkOut, rooms, nationality]);

  const mock = sample ?? (canViewCost ? hotelsForCity(cityCode, rooms?.length) : []);
  // Live or sample, never both.
  const merged = source === 'live' ? liveHotels.map((h) => {
    if (checked[h.id]) return checked[h.id];
    const p = h.needsPriceCheck ? late.prices[h.id] : undefined;
    return p ? { ...h, ...p, needsPriceCheck: undefined } : h;
  }) : mock;
  const q = query.trim().toLowerCase();
  const filtered = merged
    .filter((h) => (!starFilter || h.stars === starFilter) && (!q || h.name.toLowerCase().includes(q)))
    // Cheapest first (unpriced hotels last), or most stars first.
    .sort((a, b) => sort === 'stars' ? b.stars - a.stars
      : Number(!!a.needsPriceCheck) - Number(!!b.needsPriceCheck) || a.pricePerNightPaise - b.pricePerNightPaise);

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
        <SourceBadge source={source} liveCount={merged.filter((h) => !h.needsPriceCheck).length} loading={late.loading} />
      </div>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[rgb(var(--text-tertiary))]" aria-hidden />
          <input type="search" aria-label="Search hotel name" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by hotel name"
            className="h-10 w-full rounded-sm border border-border bg-surface pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-crimson-500" autoComplete="off" />
        </div>
        <select aria-label="Sort hotels" value={sort} onChange={(e) => setSort(e.target.value as 'price' | 'stars')}
          className="h-10 rounded-sm border border-border bg-surface px-3 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-crimson-500">
          <option value="price">Price: low to high</option>
          <option value="stars">Stars: high to low</option>
        </select>
      </div>

      {warning && source !== 'live' && (
        <div className="rounded-md border border-warning-500/30 bg-amber-50 text-amber-700 px-3 py-2 text-xs mb-3">
          Live prices couldn&apos;t load. Try again in a minute. Showing indicative prices for now.
        </div>
      )}

      {/* Persistent live region: announces the search and then how many hotels are listed. */}
      <p role="status" className="sr-only">{source === 'loading' ? `Searching live hotels in ${cityName}…` : `${filtered.length} hotel${filtered.length !== 1 ? 's' : ''}`}</p>
      <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-2">
        {source === 'loading' && (
          <div className="text-center py-12 text-sm text-[rgb(var(--text-secondary))]">
            <Spinner size="sm" className="inline mr-2" /> Searching live hotels in {cityName}…
          </div>
        )}
        {source !== 'loading' && filtered.map((h) => (
          <div key={h.id} className={`p-4 rounded-md border ${h.id === currentHotelId ? 'border-crimson-500 bg-crimson-50/40' : 'border-border-subtle bg-surface'}`}>
            <div className="flex flex-col sm:flex-row sm:items-start gap-3 sm:gap-4">
              <div className={`relative w-full h-32 sm:w-28 sm:h-24 rounded-md bg-surface-2 ${h.thumb ? 'flex' : 'hidden sm:flex'} items-center justify-center flex-shrink-0 overflow-hidden text-[rgb(var(--text-tertiary))]`}>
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
              <div className="flex items-center justify-between gap-3 sm:block sm:text-right sm:flex-shrink-0">
                <p className="text-xs text-[rgb(var(--text-secondary))]">per night</p>
                {h.needsPriceCheck && checkIn && checkOut && rooms ? (
                  <>
                    <p className="text-sm font-semibold text-ink">Price not loaded</p>
                    {/* Room offers stay out of the trip: Unifystays booking looks them up again. */}
                    <CheckPriceButton hotel={h} stay={{ checkIn, checkOut, rooms, nationality }} className="sm:mt-2" onPriced={({ roomOptions: _, ...p }) => setChecked((c) => ({ ...c, [h.id]: p }))} />
                  </>
                ) : (
                  <>
                    <p className="money text-lg text-ink">{money(h.pricePerNightPaise)}</p>
                    <Button size="sm" className="sm:mt-2" onClick={() => { onPick(h); onClose(); }} disabled={h.id === currentHotelId || h.needsPriceCheck} aria-label={`${h.id === currentHotelId ? 'Selected' : 'Select'} ${h.name}`}>
                      {h.id === currentHotelId ? 'Selected' : 'Select'}
                    </Button>
                  </>
                )}
              </div>
            </div>
          </div>
        ))}
        {source !== 'loading' && filtered.length === 0 && <p className="text-sm text-[rgb(var(--text-secondary))] text-center py-12">{merged.length === 0 ? `No hotels available in ${cityName} for these dates.` : 'No hotels match. Clear the search or the star filter.'}</p>}
      </div>
    </Dialog>
  );
}

function SourceBadge({ source, liveCount, loading }: { source: Source; liveCount: number; loading?: boolean }) {
  if (source === 'loading') return null;
  if (source === 'live') return <Pill variant="success" role="status">{liveCount} with live prices{loading ? ' · more loading…' : ''}</Pill>;
  if (source === 'unsupported-city') return <Pill variant="warning" className="whitespace-normal">Indicative prices — live rates aren&apos;t available for this city</Pill>;
  return <Pill variant="warning" className="whitespace-normal">Indicative prices — live rates unavailable right now</Pill>;
}
