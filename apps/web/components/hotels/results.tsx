'use client';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Pill } from '@/components/ui/pill';
import { Input } from '@/components/ui/input';
import { EmptyState } from '@/components/ui/empty-state';
import { Pass, PassMain, PassStub, Perforation } from '@/components/ui/pass';
import { useSearchMoney, PriceViewToggle } from '@/components/search/price-view';
import type { Hotel } from '@/lib/itinerary/types';
import { freeUntil } from '@/lib/itinerary/display';
import { Star, Search, Hotel as HotelIcon } from 'lucide-react';
import Link from 'next/link';
import { SelectHotelButton } from './select-hotel-button';
import { HotelPhoto } from './hotel-photo';
import { isLiveHotelId } from '@/lib/hotels/supplier';
import { MAX_SHARED_HOTELS } from '@/lib/hotels/share';
import { createHotelShareAction } from '@/app/actions/hotel-share';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { toast } from '@/components/ui/toast';
import { CheckPriceButton, type PriceCheckStay } from './check-price';
import { useLoadMore, LoadMore } from '@/components/activities/activity-filters';

interface Props {
  hotels: Hotel[];
  nights: number;
  checkin?: string;
  adults?: string;
  /** The search these results answer. With it, agents can share 2–4 hotels for a customer to choose from. */
  share?: { cityName: string; checkIn: string; checkOut: string; rooms: Array<{ adults: number; children?: number }> };
  /** The searched stay, for "Check price" on live hotels listed without a price. */
  stay?: PriceCheckStay;
  /** Why the list may be empty, so the empty state tells the truth. */
  empty?: 'none' | 'failed' | 'filtered' | 'sample';
  /** Board, refundable and sort from the address, so a refresh keeps them. */
  initialFilters?: { board?: string; refundable?: boolean; sort?: string };
  /** The supplier sent a full page: say these are its top hotels, not every hotel in the city. */
  capped?: boolean;
  /** The list was shown before every price arrived: keep asking and fill them in. */
  latePrices?: { searchIds: string[]; checkIn: string; checkOut: string };
}

type LatePrice = { pricePerNightPaise: number; refundable: boolean };
const LATE_EVERY_MS = 3_000;
const LATE_FOR_MS = 45_000;

/** Prices the supplier sends after the list is on screen. Stops when the supplier is done or after LATE_FOR_MS. */
function useLatePrices(late: Props['latePrices']) {
  const [prices, setPrices] = useState<Record<string, LatePrice>>({});
  const [loading, setLoading] = useState(!!late);
  const key = late ? late.searchIds.join(',') : '';
  useEffect(() => {
    if (!late) { setLoading(false); return; }
    let stop = false;
    const until = Date.now() + LATE_FOR_MS;
    setLoading(true);
    (async () => {
      while (!stop && Date.now() < until) {
        await new Promise((r) => setTimeout(r, LATE_EVERY_MS));
        if (stop) return;
        const r = await fetch('/api/hotel-prices', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(late) })
          .then((x) => x.json()).catch(() => null);
        if (stop) return;
        if (r?.ok && r.prices?.length) setPrices((old) => { const next = { ...old }; for (const p of r.prices) next[p.id] = { pricePerNightPaise: p.pricePerNightPaise, refundable: p.refundable }; return next; });
        if (!r?.ok || r.done) break;
      }
      if (!stop) setLoading(false);
    })();
    return () => { stop = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return { prices, loading };
}

type Sort = 'price-asc' | 'price-desc' | 'stars-desc';
/** BEST_BOARD in lib/hotels/unifystays (server-only): the board is known once rooms are opened. */
const BEST_BOARD_LABEL = 'Best available rate';
const BOARDS = ['Room Only', 'Breakfast Included', 'Half Board', 'Full Board', 'All Inclusive'];
const selectCls = 'h-10 rounded-md border border-border bg-surface px-2 text-sm';

const EMPTY_COPY: Record<NonNullable<Props['empty']>, { title: string; body: string }> = {
  none: { title: 'No live availability for these dates', body: 'The hotels we search have no rooms for this stay. Try shifting the dates by a day or changing the guests.' },
  failed: { title: 'Hotel prices couldn\u2019t load', body: 'Something went wrong while asking for live rates. Search again in a minute.' },
  filtered: { title: 'No hotels at this star rating', body: 'Choose a wider star rating and search again.' },
  sample: { title: 'No hotels to show for this city', body: 'Live hotel rates aren\u2019t connected, and there are no sample hotels for this city.' },
};

/**
 * No supplier photo: an ink plate carrying the property's own facts (star band
 * and city code) rather than a grey placeholder box.
 */
function InkPlate({ stars, cityCode }: { stars: number; cityCode: string }) {
  return (
    <div className="w-full h-full rounded-md bg-ink text-white flex flex-col items-center justify-center gap-2">
      <span className="inline-flex items-center gap-0.5 text-amber-500" aria-hidden>
        {Array.from({ length: stars }).map((_, i) => <Star key={i} className="w-3.5 h-3.5 fill-amber-500" />)}
      </span>
      <span className="font-mono text-[15px] font-bold tracking-[0.06em] tnum">{cityCode}</span>
    </div>
  );
}

export function HotelResults({ hotels: searched, nights, checkin, adults, share, stay, empty = 'none', initialFilters, capped, latePrices }: Props) {
  const late = useLatePrices(latePrices);
  const { fmt: money, customer, canSeeNet } = useSearchMoney('HOTEL');
  const sp = useSearchParams();
  const [checked, setChecked] = useState<Record<string, Hotel>>({});
  // Late prices take their place in the order; a card price-checked by hand stays where it is.
  const withLate = useMemo(() => searched.map((h) => {
    const p = h.needsPriceCheck ? late.prices[h.id] : undefined;
    return p ? { ...h, ...p, needsPriceCheck: undefined } : h;
  }), [searched, late.prices]);
  const hotels = useMemo(() => withLate.map((h) => checked[h.id] ?? h), [withLate, checked]);
  const [q, setQ] = useState('');
  const [board, setBoard] = useState(initialFilters?.board && BOARDS.includes(initialFilters.board) ? initialFilters.board : '');
  const [refundable, setRefundable] = useState(!!initialFilters?.refundable);
  const [sort, setSort] = useState<Sort>(initialFilters?.sort === 'price-desc' || initialFilters?.sort === 'stars-desc' ? initialFilters.sort : 'price-asc');
  const query = q.trim().toLowerCase();
  // Filtered and ordered on the search as it came in, so a card that is price-checked stays where it is.
  const filtered = useMemo(() => {
    const rows = withLate.filter((h) => {
      if (query && !h.name.toLowerCase().includes(query) && !h.address.toLowerCase().includes(query)) return false;
      // Hotels whose board is only known once rooms are opened stay visible: their card says so.
      if (board && h.mealPlan !== board && h.mealPlan !== BEST_BOARD_LABEL) return false;
      if (refundable && !h.refundable) return false;
      return true;
    });
    return rows.sort((a, b) => {
      if (!!a.needsPriceCheck !== !!b.needsPriceCheck) return a.needsPriceCheck ? 1 : -1;   // unpriced always last
      if (sort === 'price-desc') return b.pricePerNightPaise - a.pricePerNightPaise;
      if (sort === 'stars-desc') return b.stars - a.stars || a.pricePerNightPaise - b.pricePerNightPaise;
      return a.pricePerNightPaise - b.pricePerNightPaise;
    }).map((h) => checked[h.id] ?? h);
  }, [withLate, checked, query, board, refundable, sort]);
  // A price check updates one card in place; only a filter change goes back to the first batch.
  const page = useLoadMore(filtered, `${query}|${board}|${refundable}|${sort}`);
  const filtersOn = !!(query || board || refundable);
  // Kept in the address without a new supplier search, so a refresh or a shared link keeps the view.
  function setView(next: { board?: string; refundable?: boolean; sort?: Sort }) {
    const p = new URLSearchParams(window.location.search);
    const b = next.board ?? board, r = next.refundable ?? refundable, s = next.sort ?? sort;
    if (b) p.set('board', b); else p.delete('board');
    if (r) p.set('refundable', '1'); else p.delete('refundable');
    if (s !== 'price-asc') p.set('sort', s); else p.delete('sort');
    window.history.replaceState(window.history.state, '', `?${p}`);
    if (next.board !== undefined) setBoard(next.board);
    if (next.refundable !== undefined) setRefundable(next.refundable);
    if (next.sort !== undefined) setSort(next.sort);
  }
  const clearFilters = () => { setQ(''); setView({ board: '', refundable: false }); };
  const [picked, setPicked] = useState<string[]>([]);
  const [sharing, setSharing] = useState(false);
  const [shared, setShared] = useState<{ token: string; markupPct: number } | null>(null);
  const chosen = hotels.filter((h) => picked.includes(h.id));
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= MAX_SHARED_HOTELS ? p : [...p, id]));
  async function shareOptions() {
    if (!share) return;
    setSharing(true);
    // Only what the customer page shows: a live hotel carries every room rate, which is too much to post.
    const slim = chosen.map(({ id, name, stars, address, thumb, room, mealPlan, refundable, pricePerNightPaise, cityCode }) => ({ id, name, stars, address, thumb, room, mealPlan, refundable, pricePerNightPaise, cityCode }));
    const r = await createHotelShareAction({ ...share, hotels: slim }).catch(() => ({ ok: false as const, error: 'Could not create the link. Try again.' }));
    setSharing(false);
    if (r.ok) setShared({ token: r.token, markupPct: r.markupPct }); else toast.error('Could not share', r.error);
  }
  const shareUrl = shared ? `${typeof window !== 'undefined' ? window.location.origin : ''}/p/hotels/${shared.token}` : '';

  if (!hotels.length) {
    return <EmptyState icon={<HotelIcon className="w-5 h-5" />} title={EMPTY_COPY[empty].title} body={EMPTY_COPY[empty].body} />;
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-0 sm:min-w-[240px] max-w-md basis-full sm:basis-auto">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[rgb(var(--text-tertiary))]" />
          <Input type="search" aria-label="Filter hotels by name or area" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by hotel name or area" className="pl-9" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PriceViewToggle />
          <select aria-label="Board" className={selectCls} value={board} onChange={(e) => setView({ board: e.target.value })}>
            <option value="">Any board</option>
            {BOARDS.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
          <select aria-label="Sort hotels" className={selectCls} value={sort} onChange={(e) => setView({ sort: e.target.value as Sort })}>
            <option value="price-asc">Price: low to high</option>
            <option value="price-desc">Price: high to low</option>
            <option value="stars-desc">Stars: high to low</option>
          </select>
          <button type="button" aria-pressed={refundable} onClick={() => setView({ refundable: !refundable })}
            className={`h-10 px-3 rounded-md border text-sm font-medium transition-colors ${refundable ? 'border-crimson-700 bg-crimson-50 text-crimson-700' : 'border-border bg-surface text-ink-soft hover:border-border-strong'}`}>Refundable only</button>
        </div>
      </div>
      <p className="text-sm text-[rgb(var(--text-secondary))]" aria-live="polite">
        <span className="font-bold text-ink tnum">{filtered.length}</span>{filtersOn ? ` of ${hotels.length}` : ''} properties · <span className="tnum">{nights}</span> night{nights !== 1 ? 's' : ''}
        {capped && <span className="block text-xs">Showing the supplier&apos;s top recommended hotels in this city.</span>}
        {late.loading && <span role="status" className="block text-xs">Getting more live prices… hotels fill in as the supplier answers.</span>}
      </p>
      {filtered.length === 0 && (
        <EmptyState dense title="No hotels match these filters" body="Try a shorter name, any board, or include non-refundable rates." secondary={{ label: 'Clear filters', onClick: clearFilters }} />
      )}
      {page.visible.map((h) => (
        <Pass key={h.id} className="lift">
          <PassMain className="flex flex-col sm:flex-row gap-4 lg:gap-5">
            <div className="w-full h-[160px] sm:w-[128px] sm:h-[128px] lg:w-[150px] lg:h-[150px] shrink-0 rounded-md overflow-hidden">
              <HotelPhoto thumb={h.thumb} allImages={h.allImages} hotelName={h.name} className="w-full h-full rounded-md" placeholder={<InkPlate stars={h.stars} cityCode={h.cityCode} />} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                {share && (
                  <label className={`order-last ml-auto inline-flex items-center gap-1.5 min-h-9 px-2 rounded-md border text-[12.5px] font-semibold cursor-pointer select-none ${picked.includes(h.id) ? 'border-crimson-700 bg-crimson-50 text-crimson-700' : 'border-border text-ink-soft hover:border-border-strong'} ${h.needsPriceCheck || (!picked.includes(h.id) && picked.length >= MAX_SHARED_HOTELS) ? 'opacity-50 cursor-not-allowed' : ''}`}>
                    <input type="checkbox" className="accent-crimson-700" checked={picked.includes(h.id)} disabled={h.needsPriceCheck || (!picked.includes(h.id) && picked.length >= MAX_SHARED_HOTELS)} onChange={() => toggle(h.id)} aria-label={`Compare ${h.name}`} />
                    Compare
                  </label>
                )}
                <span className="inline-flex items-center gap-0.5 text-amber-700" role="img" aria-label={`${h.stars} star`}>{Array.from({ length: h.stars }).map((_, i) => <Star key={i} className="w-3.5 h-3.5 fill-amber-700" />)}</span>
                {h.needsPriceCheck ? <Pill variant="neutral">Price on check</Pill> : isLiveHotelId(h.id) ? <Pill variant="live">Live</Pill> : <Pill variant="warning">Indicative price</Pill>}
              </div>
              <h3 className="mt-1 text-[17px] font-bold text-ink tracking-[-0.01em] leading-tight">
                {h.id.startsWith('HB-') ? <Link href={`/hotels/${h.id}?${new URLSearchParams({ from: `/hotels?${sp.toString()}` })}` as any} className="hover:text-crimson-700">{h.name}</Link> : h.name}
              </h3>
              <p className="mt-0.5 text-[12.5px] text-[rgb(var(--text-secondary))] truncate">
                {h.address}
                {h.latitude != null && h.longitude != null && <> · <a href={`https://www.google.com/maps?q=${h.latitude},${h.longitude}`} target="_blank" rel="noopener noreferrer" className="font-semibold text-crimson-700 hover:underline">Map<span className="sr-only"> of {h.name} (opens in a new tab)</span></a></>}
              </p>
              {h.facilities?.length ? <p className="mt-1 text-[12px] text-[rgb(var(--text-secondary))] line-clamp-1">{h.facilities.slice(0, 5).join(' · ')}</p> : null}
              {h.rating && (
                <div className="mt-2 flex items-center gap-2 text-[13px]">
                  <span className="inline-flex items-center px-1.5 py-0.5 rounded-[5px] bg-ink text-white font-bold text-[12px] tnum">{h.rating.score}</span>
                  <span className="text-[rgb(var(--text-secondary))]">{h.rating.label} · <span className="tnum">{h.rating.reviewCount}</span> ratings</span>
                </div>
              )}
              {/* Fact grid: 2 columns on phones (room spans both), 3 on wider screens
                  with the room cell taking the spare width instead of truncating. */}
              <div className="mt-3 grid grid-cols-2 sm:grid-cols-[minmax(0,auto)_minmax(0,1fr)_minmax(0,auto)] gap-x-5 gap-y-2.5">
                <div className="min-w-0"><div className="label">Board</div><div className="mt-0.5 text-[13px] font-bold text-ink leading-snug">{h.mealPlan}</div></div>
                <div className="min-w-0 col-span-2 sm:col-span-1 order-last sm:order-none"><div className="label">Room</div><div className="mt-0.5 text-[13px] font-bold text-ink leading-snug line-clamp-2" title={h.room.name}>{h.room.name}</div></div>
                <div className="min-w-0"><div className="label">Cancellation</div>{(() => {
                  if (h.needsPriceCheck) return <div className="mt-0.5 text-[13px] font-bold leading-snug text-[rgb(var(--text-secondary))]">After price check</div>;
                  const until = h.refundable ? freeUntil(h.roomOptions?.[0]?.cancellationPolicies) : null;
                  return <div className={`mt-0.5 text-[13px] font-bold leading-snug ${h.refundable ? 'text-success-600' : 'text-[rgb(var(--text-secondary))]'}`} title={until ? 'Hotel local time' : undefined}>{until ? `Free until ${until}` : h.refundable ? 'Fully refundable' : 'Non-refundable'}</div>;
                })()}</div>
              </div>
              {h.roomOptions && h.roomOptions.length > 1 && (
                <details className="mt-3 group/rooms">
                  <summary className="cursor-pointer text-[12.5px] font-bold text-crimson-700 hover:underline select-none">{h.roomOptions.length} room and board options</summary>
                  <div className="mt-2 overflow-x-auto">
                    <table className="gg-table text-[12.5px]">
                      <thead><tr><th>Room</th><th>Board</th><th>Cancellation</th><th className="text-right">Total</th></tr></thead>
                      <tbody>
                        {h.roomOptions.map((r, i) => (
                          <tr key={i}><td>{r.roomName}{r.promotions?.length ? <span className="block text-[11.5px] text-crimson-700">{r.promotions.map((p) => p.name).filter(Boolean).join(' · ')}</span> : null}</td><td>{r.board}</td><td>{r.refundable ? <span className="text-success-600 font-semibold">{freeUntil(r.cancellationPolicies) ? `Free until ${freeUntil(r.cancellationPolicies)}` : 'Refundable'}</span> : <span className="text-[rgb(var(--text-tertiary))]">Non-refundable</span>}</td><td className="text-right money">{money(r.totalPaise)}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              )}
            </div>
          </PassMain>
          <Perforation />
          <PassStub>
            <div className="label" title={customer ? 'Your markup added; destination and season rules apply when the trip is saved' : 'Your cost before markup'}>{customer ? 'Customer price per night (est.)' : 'Net per night'}</div>
            {h.needsPriceCheck ? (
              <>
                <div className="text-[14px] font-bold text-ink leading-tight">Price not loaded</div>
                {stay && <CheckPriceButton hotel={h} stay={stay} className="mt-2 w-full" onPriced={(p) => setChecked((c) => ({ ...c, [h.id]: p }))} />}
              </>
            ) : (
              <>
                <div className="money text-[24px] text-ink leading-none">{money(h.pricePerNightPaise)}</div>
                <div className="text-[12px] text-[rgb(var(--text-secondary))] tnum">{money(h.pricePerNightPaise * nights)} for {nights} night{nights !== 1 ? 's' : ''}</div>
                {!isLiveHotelId(h.id) && <div className="text-[11.5px] font-semibold text-amber-700">Indicative price, not bookable</div>}
                {stay && h.id.startsWith('US-') && !h.roomOptions && <CheckPriceButton hotel={h} stay={stay} label="See rooms" className="mt-2 w-full" onPriced={(p) => setChecked((c) => ({ ...c, [h.id]: p }))} />}
              </>
            )}
            <SelectHotelButton hotel={h} checkin={checkin} nights={nights} adults={adults} rooms={stay?.rooms} />
          </PassStub>
        </Pass>
      ))}
      <LoadMore m={page} />
      {share && picked.length > 0 && (
        <div role="region" aria-label="Hotels to compare" className="sticky bottom-16 z-20 rounded-lg bg-ink text-white shadow-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm min-w-0"><span className="font-bold tnum">{picked.length}</span> of {MAX_SHARED_HOTELS} selected{picked.length < 2 ? '. Pick one more to share.' : ''}<span className="hidden sm:inline text-white/70"> · {chosen.map((h) => h.name).join(', ')}</span></p>
          <div className="flex items-center gap-2 ml-auto">
            <Button size="sm" variant="ghost" className="text-white hover:text-white hover:bg-white/10" onClick={() => setPicked([])}>Clear</Button>
            <Button size="sm" disabled={picked.length < 2 || sharing} onClick={shareOptions}>{sharing ? 'Creating link…' : 'Share with customer'}</Button>
          </div>
        </div>
      )}
      <Dialog open={!!shared} onClose={() => setShared(null)} title="Hotel options ready to share" size="md">
        {shared && (
          <div className="space-y-4">
            <p className="text-sm text-[rgb(var(--text-secondary))]">Your customer sees these {chosen.length} hotels side by side, with your {canSeeNet ? `${shared.markupPct}% ` : ''}hotel markup included, and can tell you which one they prefer. They don&apos;t need to log in.</p>
            {chosen.some((h) => !isLiveHotelId(h.id)) && <p role="status" className="rounded-md border border-warning-500/30 bg-amber-50 text-amber-700 px-3 py-2 text-xs">Some of these are indicative prices, not live rates. Your customer sees them marked &ldquo;Indicative price&rdquo;. Check the live price before they commit.</p>}
            <div className="flex items-center gap-2">
              <Input value={shareUrl} readOnly aria-label="Customer link" className="font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
              <Button size="sm" variant="secondary" onClick={() => navigator.clipboard.writeText(shareUrl).then(() => toast.success('Link copied'), () => toast.error('Could not copy', 'Select the link and copy it.'))}>Copy</Button>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <a href={shareUrl} target="_blank" rel="noreferrer" className="inline-flex items-center min-h-10 px-4 rounded-md border border-border text-sm font-semibold text-ink hover:border-border-strong">Preview</a>
              <a href={`https://wa.me/?text=${encodeURIComponent(`Here are ${chosen.length} hotel options for your ${share?.cityName ?? ''} stay. Have a look and tell me which you prefer:\n\n${shareUrl}`)}`} target="_blank" rel="noreferrer" className="inline-flex items-center min-h-10 px-4 rounded-md bg-[#107C41] text-white text-sm font-semibold hover:bg-[#0B6334]">Send on WhatsApp</a>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
