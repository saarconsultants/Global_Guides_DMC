'use client';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Pill } from '@/components/ui/pill';
import { EmptyState } from '@/components/ui/empty-state';
import { encodeRooms, MAX_ADULTS, MAX_CHILDREN } from '@/lib/hotels/occupancy';
import { Dialog } from '@/components/ui/dialog';
import { ImageWithFallback } from '@/components/common/image-with-fallback';
import { ExpandableText } from '@/components/common/expandable-text';
import { useSearchMoney } from '@/components/search/price-view';
import { Clock, MapPin, Tag, Ticket } from 'lucide-react';
import type { Activity } from '@/lib/itinerary/types';
import { supplierOf, fmtDuration, unitPrice, listOnlyLabel } from '@/lib/activities/format';
import { ActivityInfo, ActivityOptions, ListingCheck } from '@/components/activities/activity-info';
import { ActivityFilterBar, LoadMore, useActivityFilters, useLoadMore } from '@/components/activities/activity-filters';

/**
 * No supplier photo: the same ink plate the stay card uses, so the two
 * fallbacks agree across the surface family.
 */
const ImgFallback = (
  <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-ink text-white">
    <Ticket className="w-7 h-7 text-amber-500" />
    <span className="label text-white/50">Tour</span>
  </div>
);

/** The promises worth seeing before opening the details. */
function cardFacts(a: Activity): string[] {
  const options = a.options ?? [];
  return [
    a.supplierName,
    options.some((o) => o.instantConfirmation) && 'Instant confirmation',
    options.some((o) => o.freeCancellation) && 'Free cancellation',
  ].filter(Boolean) as string[];
}

interface Props {
  activities: Activity[]; cityName: string;
  /** Catalogue city code: with it, 'Plan a trip here' starts a trip there. Supplier-directory cities (LM-) have no trip route. */
  cityCode?: string;
  travellers: number; childCount?: number; date?: string;
}

export function ActivitiesBrowser({ activities, cityName, cityCode, travellers, childCount = 0, date }: Props) {
  const { fmt: money, customer } = useSearchMoney('ACTIVITY');
  // Keyed by the listed activity's id: a checked listing stays checked on its card and isn't asked again.
  const [over, setOver] = useState<Record<string, Activity>>({});
  const [detail, setDetail] = useState<{ key: string; a: Activity } | null>(null);
  const list = useMemo(() => activities.map((a) => over[a.id] ?? a), [activities, over]);
  const keyOf = useMemo(() => new Map(activities.map((a) => [over[a.id] ?? a, a.id])), [activities, over]);
  const filters = useActivityFilters(list);
  const party = travellers + childCount;
  const tripHref = cityCode && !cityCode.startsWith('LM-')
    ? `/itinerary/new?${new URLSearchParams({ dest: cityCode, ...(date ? { date } : {}), adults: String(travellers),
        ...(travellers <= MAX_ADULTS && childCount > 0 && childCount <= MAX_CHILDREN ? { occ: encodeRooms([{ adults: travellers, children: childCount, childAges: Array.from({ length: childCount }, () => 8) }]) } : {}) })}`
    : null;
  const open = (a: Activity) => setDetail({ key: keyOf.get(a) ?? a.id, a });
  const page = useLoadMore(filters.filtered);
  const fromPrice = (a: Activity) => (a.pricePaise > 0 ? money(a.pricePaise) : 'Price on request');

  return (
    <>
      <ActivityFilterBar f={filters} total={activities.length} />
      {filters.filtered.length === 0 && <EmptyState dense title="Nothing matches these filters" secondary={{ label: 'Clear filters', onClick: filters.reset }} />}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {page.visible.map((a) => (
          <article key={a.id} className="group relative h-full flex flex-col rounded-lg bg-surface border border-border-subtle shadow-sm overflow-hidden lift">
              <div className="w-full h-40 bg-navy-50 relative">
                <ImageWithFallback src={a.thumb} alt={a.name} className="w-full h-40 object-cover" fallback={ImgFallback} />
                <span className="absolute top-2.5 left-2.5">{a.listOnly ? <Pill variant="warning">{listOnlyLabel(a)}</Pill> : supplierOf(a) ? <Pill variant="live">Live</Pill> : <Pill variant="warning">Sample</Pill>}</span>
              </div>
              <div className="px-4 pt-3.5 pb-3 flex-1">
                <h3 className="font-bold text-ink text-[15px] leading-snug group-hover:text-crimson-700 transition-colors">
                  {/* The whole card opens the details; the button carries only the name for screen readers. */}
                  <button type="button" onClick={() => open(a)} className="text-left after:absolute after:inset-0 after:content-[''] focus-visible:outline-none after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-crimson-500">{a.name}</button>
                </h3>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] font-medium text-[rgb(var(--text-secondary))]">
                  {fmtDuration(a.durationMin) && <span className="inline-flex items-center gap-1 tnum"><Clock className="w-3.5 h-3.5" />{fmtDuration(a.durationMin)}</span>}
                  <span className="inline-flex items-center gap-1"><MapPin className="w-3.5 h-3.5" />{cityName}</span>
                  {a.supplierCategory && <span className="inline-flex items-center gap-1"><Tag className="w-3.5 h-3.5" />{a.supplierCategory}</span>}
                </div>
                {cardFacts(a).length > 0 && <p className="mt-1.5 text-[12px] text-[rgb(var(--text-secondary))]">{cardFacts(a).join(' · ')}</p>}
              </div>
              <div className="mt-auto border-t-2 border-dashed border-border-subtle px-4 py-3 flex items-end justify-between">
                {a.listOnly
                  ? <div><div className="label">Listed from</div><div className="money text-[17px] text-ink mt-0.5">{fromPrice(a)}</div></div>
                  : <div><div className="label">{unitPrice(a).basis === 'group' ? 'Private, per group' : 'From, per person'}{customer ? ' (est.)' : ''}</div><div className="money text-[17px] text-ink mt-0.5">{money(unitPrice(a).paise)}</div></div>}
                <span aria-hidden className="text-[12.5px] font-bold text-crimson-700">{(a.options?.length ?? 0) > 1 ? `${a.options!.length} options` : 'Details'}</span>
              </div>
          </article>
        ))}
      </div>
      <LoadMore m={page} />

      <Dialog open={!!detail} onClose={() => setDetail(null)} title={detail?.a.name ?? 'Activity'} size="lg">
        {detail && (() => { const d = detail.a; return (
          <div className="space-y-4">
            <div className="w-full h-60 rounded-md overflow-hidden bg-navy-50">
              <ImageWithFallback src={d.thumb} alt={d.name} className="w-full h-60 object-cover" fallback={ImgFallback} />
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[13px] font-medium text-[rgb(var(--text-secondary))]">
              {d.listOnly ? <Pill variant="warning">{listOnlyLabel(d)}</Pill> : supplierOf(d) ? <Pill variant="live">Live</Pill> : <Pill variant="warning">Sample · not bookable</Pill>}
              {fmtDuration(d.durationMin) && <span className="inline-flex items-center gap-1 tnum"><Clock className="w-3.5 h-3.5" />{fmtDuration(d.durationMin)}</span>}
              <span className="inline-flex items-center gap-1 capitalize"><Tag className="w-3.5 h-3.5" />{d.supplierCategory ?? d.category}</span>
              <span className="inline-flex items-center gap-1"><MapPin className="w-3.5 h-3.5" />{cityName}</span>
              {d.supplierName && <span>Operator: {d.supplierName}{d.supplierVerified ? ' (verified)' : ''}</span>}
            </div>
            {d.listOnly ? (
              <>
                <ListingCheck a={d} adults={travellers} childCount={childCount} onBookable={(n) => { setOver((o) => ({ ...o, [detail.key]: n })); setDetail({ key: detail.key, a: n }); }} />
                <ActivityInfo a={d} />
              </>
            ) : d.leamigo ? (
              <>
                <ActivityOptions a={d} date={date} />
                <ActivityInfo a={d} />
              </>
            ) : d.description ? (
              <div>
                <p className="label mb-1.5">About this experience</p>
                <ExpandableText text={d.description} maxChars={320} className="text-sm text-ink leading-relaxed" />
              </div>
            ) : (
              <p className="text-sm text-[rgb(var(--text-secondary))]">The supplier has not provided a description for this activity.</p>
            )}
            <div className="flex flex-wrap items-end justify-between gap-3 pt-3 border-t-2 border-dashed border-border-subtle">
              {d.listOnly ? (
                <>
                  <div>
                    <p className="label">Listed from</p>
                    <p className="money text-[22px] text-ink mt-0.5">{fromPrice(d)}</p>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <p className="label">{customer ? 'Customer price, ' : ''}{unitPrice(d).basis === 'group' ? 'private, per group' : 'from, per person'}{customer ? ' (est.)' : ''}</p>
                    <p className="money text-[22px] text-ink mt-0.5">{money(unitPrice(d).paise)}</p>
                    {supplierOf(d) && <p className="text-xs text-[rgb(var(--text-secondary))] mt-0.5 tnum">{money(d.pricePaise)} for {party} traveller{party !== 1 ? 's' : ''}</p>}
                  </div>
                </>
              )}
              <div className="text-right space-y-1.5">
                <p className="text-xs text-[rgb(var(--text-secondary))] max-w-[240px] ml-auto">To attach it to a trip, use <span className="font-bold text-ink">Add activity</span> on any day in the builder.</p>
                {tripHref && <Link href={tripHref as any} className="inline-flex items-center min-h-10 px-4 rounded-md border border-border text-sm font-semibold text-ink hover:border-border-strong">Plan a trip to {cityName}</Link>}
              </div>
            </div>
          </div>
        ); })()}
      </Dialog>
    </>
  );
}
