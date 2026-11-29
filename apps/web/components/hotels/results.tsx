'use client';
import { useState } from 'react';
import { Pill } from '@/components/ui/pill';
import { Input } from '@/components/ui/input';
import { EmptyState } from '@/components/ui/empty-state';
import { Pass, PassMain, PassStub, Perforation } from '@/components/ui/pass';
import { useMoney } from '@/components/providers/currency-provider';
import type { Hotel } from '@/lib/itinerary/types';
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
}

const EMPTY_COPY: Record<NonNullable<Props['empty']>, { title: string; body: string }> = {
  none: { title: 'No live availability for these dates', body: 'The hotels we search have no rooms for this stay. Try shifting the dates by a day or changing the guests.' },
  failed: { title: 'Hotel prices couldn\u2019t load', body: 'Something went wrong while asking for live rates. Search again in a minute.' },
  filtered: { title: 'No hotels match these filters', body: 'Widen the star, board or refundable filters and search again.' },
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

/** "08 Nov, 23:59" — first date a cancellation fee applies (hotel local time, as supplied). */
function freeUntil(policies?: Array<{ from: string }>): string | null {
  const first = [...(policies ?? [])].sort((a, b) => a.from.localeCompare(b.from))[0];
  const m = first?.from.match(/^\d{4}-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!m) return null;
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m[1]! - 1];
  return `${m[2]} ${mon}, ${m[3]}:${m[4]}`;
}

export function HotelResults({ hotels: searched, nights, checkin, adults, share, stay, empty = 'none' }: Props) {
  const money = useMoney();
  const [checked, setChecked] = useState<Record<string, Hotel>>({});
  const hotels = searched.map((h) => checked[h.id] ?? h);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [sharing, setSharing] = useState(false);
  const [shared, setShared] = useState<{ token: string; markupPct: number } | null>(null);
  const chosen = hotels.filter((h) => picked.includes(h.id));
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= MAX_SHARED_HOTELS ? p : [...p, id]));
  async function shareOptions() {
    if (!share) return;
    setSharing(true);
    // Only what the customer page shows: a live hotel carries every room rate, which is too much to post.
    const slim = chosen.map(({ id, name, stars, address, thumb, room, mealPlan, refundable, pricePerNightPaise }) => ({ id, name, stars, address, thumb, room, mealPlan, refundable, pricePerNightPaise }));
    const r = await createHotelShareAction({ ...share, hotels: slim }).catch(() => ({ ok: false as const, error: 'Could not create the link. Try again.' }));
    setSharing(false);
    if (r.ok) setShared({ token: r.token, markupPct: r.markupPct }); else toast.error('Could not share', r.error);
  }
  const shareUrl = shared ? `${typeof window !== 'undefined' ? window.location.origin : ''}/p/hotels/${shared.token}` : '';

  if (!hotels.length) {
    return <EmptyState icon={<HotelIcon className="w-5 h-5" />} title={EMPTY_COPY[empty].title} body={EMPTY_COPY[empty].body} />;
  }

  const query = q.trim().toLowerCase();
  const filtered = query
    ? hotels.filter((h) => h.name.toLowerCase().includes(query) || h.address.toLowerCase().includes(query))
    : hotels;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-0 sm:min-w-[240px] max-w-md basis-full sm:basis-auto">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[rgb(var(--text-tertiary))]" />
          <Input type="search" aria-label="Filter hotels by name or area" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by hotel name or area" className="pl-9" />
        </div>
        <p className="text-sm text-[rgb(var(--text-secondary))]"><span className="font-bold text-ink tnum">{filtered.length}</span>{query ? ` of ${hotels.length}` : ''} properties · <span className="tnum">{nights}</span> night{nights !== 1 ? 's' : ''}</p>
      </div>
      {filtered.length === 0 && (
        <EmptyState dense title={`Nothing matches “${q}”`} body="Try a shorter name or the neighbourhood." secondary={{ label: 'Clear filter', onClick: () => setQ('') }} />
      )}
      {filtered.map((h) => (
        <Pass key={h.id} className="lift">
          <PassMain className="flex flex-col sm:flex-row gap-4 lg:gap-5">
            <div className="w-full h-[160px] sm:w-[128px] sm:h-[128px] lg:w-[150px] lg:h-[150px] shrink-0 rounded-md overflow-hidden">
              <HotelPhoto thumb={h.thumb} allImages={h.allImages} hotelName={h.name} className="w-full h-full rounded-md" placeholder={<InkPlate stars={h.stars} cityCode={h.cityCode} />} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                {share && (
                  <label className={`order-last ml-auto inline-flex items-center gap-1.5 min-h-9 px-2 rounded-md border text-[12.5px] font-semibold cursor-pointer select-none ${picked.includes(h.id) ? 'border-crimson-700 bg-crimson-50 text-crimson-700' : 'border-border text-ink-soft hover:border-border-strong'} ${!picked.includes(h.id) && picked.length >= MAX_SHARED_HOTELS ? 'opacity-50 cursor-not-allowed' : ''}`}>
                    <input type="checkbox" className="accent-crimson-700" checked={picked.includes(h.id)} disabled={h.needsPriceCheck || (!picked.includes(h.id) && picked.length >= MAX_SHARED_HOTELS)} onChange={() => toggle(h.id)} aria-label={`Compare ${h.name}`} />
                    Compare
                  </label>
                )}
                <span className="inline-flex items-center gap-0.5 text-amber-500" role="img" aria-label={`${h.stars} star`}>{Array.from({ length: h.stars }).map((_, i) => <Star key={i} className="w-3.5 h-3.5 fill-amber-500" />)}</span>
                {isLiveHotelId(h.id) ? <Pill variant="live">Live</Pill> : <Pill variant="warning">Sample price</Pill>}
              </div>
              <h3 className="mt-1 text-[17px] font-bold text-ink tracking-[-0.01em] leading-tight">
                {h.id.startsWith('HB-') ? <Link href={`/hotels/${h.id}` as any} className="hover:text-crimson-700">{h.name}</Link> : h.name}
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
                          <tr key={i}><td>{r.roomName}{r.promotions?.length ? <span className="block text-[11.5px] text-crimson-700">{r.promotions.map((p) => p.name).filter(Boolean).join(' · ')}</span> : null}</td><td>{r.board}</td><td>{r.refundable ? <span className="text-success-600 font-semibold">{freeUntil(r.cancellationPolicies) ? `Free until ${freeUntil(r.cancellationPolicies)}` : 'Refundable'}</span> : <span className="text-[rgb(var(--text-tertiary))]">Non-refundable</span>}{r.promotions?.[0]?.name && <span className="ml-2"><Pill variant="live">{r.promotions[0].name}</Pill></span>}</td><td className="text-right money">{money(r.totalPaise)}</td></tr>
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
            <div className="label" title="Your cost before markup">Net per night</div>
            {h.needsPriceCheck ? (
              <>
                <div className="text-[14px] font-bold text-ink leading-tight">Price not loaded</div>
                {stay && <CheckPriceButton hotel={h} stay={stay} className="mt-2 w-full" onPriced={(p) => setChecked((c) => ({ ...c, [h.id]: p }))} />}
              </>
            ) : (
              <>
                <div className="money text-[24px] text-ink leading-none">{money(h.pricePerNightPaise)}</div>
                <div className="text-[12px] text-[rgb(var(--text-secondary))] tnum">{money(h.pricePerNightPaise * nights)} for {nights} night{nights !== 1 ? 's' : ''}</div>
                {!isLiveHotelId(h.id) && <div className="text-[11.5px] font-semibold text-amber-700">Sample price, not bookable</div>}
                {stay && h.id.startsWith('US-') && !h.roomOptions && <CheckPriceButton hotel={h} stay={stay} label="See rooms" className="mt-2 w-full" onPriced={(p) => setChecked((c) => ({ ...c, [h.id]: p }))} />}
              </>
            )}
            <SelectHotelButton hotel={h} checkin={checkin} nights={nights} adults={adults} rooms={stay?.rooms} />
          </PassStub>
        </Pass>
      ))}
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
            <p className="text-sm text-[rgb(var(--text-secondary))]">Your customer sees these {chosen.length} hotels side by side, with your {shared.markupPct}% hotel markup included, and can tell you which one they prefer. They don&apos;t need to log in.</p>
            {chosen.some((h) => !isLiveHotelId(h.id)) && <p role="status" className="rounded-md border border-warning-500/30 bg-amber-50 text-amber-700 px-3 py-2 text-xs">Some of these are sample prices, not live rates. Your customer sees them marked &ldquo;Indicative price&rdquo;. Check the live price before they commit.</p>}
            <div className="flex items-center gap-2">
              <Input value={shareUrl} readOnly aria-label="Customer link" className="font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
              <Button size="sm" variant="secondary" onClick={() => { navigator.clipboard.writeText(shareUrl); toast.success('Link copied'); }}>Copy</Button>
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
