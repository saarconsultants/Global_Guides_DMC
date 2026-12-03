'use client';
import { Button } from '@/components/ui/button';
import { useMoney } from '@/components/providers/currency-provider';
import type { Itinerary } from '@/lib/itinerary/types';
import { itineraryPriceBreakdown } from '@/lib/itinerary/price';
import { perHead } from '@/lib/itinerary/display';
import { Plane, Bed, Car, Sparkles, FileText, ArrowRight, Plus } from 'lucide-react';

interface Props { itinerary: Itinerary; onSave: () => void;   saveLabel?: string;
  /** Shown instead of the save button when the proposal can't be edited (booked or closed). */
  lockedNote?: string;
  /** Owner/ops: net figures plus the customer price. Counsellors: the page's money formatter already shows selling prices. */
  canViewCost: boolean;
  /** Customer total with the agency's markup (paise, before currency conversion). */
  sellPaise: number;
  flightsOn: boolean;
  /** Lines with sample prices. */
  sampleCount: number;
  /** Visa is priced only when the agency charges a visa fee. */
  visaPriced: boolean;
}

export function PriceRail({ itinerary, onSave, saveLabel, lockedNote, canViewCost, sellPaise, flightsOn, sampleCount, visaPriced }: Props) {
  const money = useMoney();
  const b = itineraryPriceBreakdown(itinerary);

  const rows: Array<{ icon: typeof Plane; label: string; paise: number; muted?: boolean }> = [
    ...(flightsOn || b.flights > 0 ? [{ icon: Plane, label: 'Flights', paise: b.flights, muted: b.flights === 0 }] : []),
    { icon: Bed,         label: 'Stays',             paise: b.stays },
    { icon: Car,         label: 'Transfers',         paise: b.transfers,  muted: b.transfers === 0 },
    { icon: Sparkles,    label: 'Activities',        paise: b.activities, muted: b.activities === 0 },
    ...(b.own > 0 ? [{ icon: Plus, label: 'Your own items', paise: b.own }] : []),
    ...(visaPriced ? [{ icon: FileText, label: 'Visa', paise: b.visa, muted: b.visa === 0 }] : []),
  ];

  return (
    <div className="rounded-lg bg-surface border border-border-subtle shadow-sm overflow-hidden">
      <div className="px-5 pt-4 pb-3">
        <div className="flex items-center justify-between">
          <h3 className="text-[16px] font-extrabold text-ink">Price summary</h3>
          <a href="#trip-summary" className="hidden lg:inline-flex items-center gap-0.5 text-[12px] font-bold text-crimson-700 hover:underline">Full summary <ArrowRight className="w-3 h-3" aria-hidden /></a>
        </div>
        {!canViewCost && <p className="mt-1 text-[12px] text-[rgb(var(--text-secondary))]">Prices include your agency&apos;s markup.</p>}
        <ul className="mt-3 divide-y divide-border-subtle text-[13.5px]">
          {rows.map((r) => (
            <li key={r.label} className="flex items-center justify-between py-2">
              <span className={`inline-flex items-center gap-2 font-semibold ${r.muted ? 'text-[rgb(var(--text-tertiary))]' : 'text-ink'}`}>
                <r.icon className={`w-4 h-4 ${r.muted ? 'text-navy-200' : 'text-crimson-700'}`} aria-hidden />{r.label}
              </span>
              <span className={r.muted ? 'text-[12px] text-[rgb(var(--text-tertiary))]' : 'money text-ink'}>{r.muted ? 'Not added' : money(r.paise)}</span>
            </li>
          ))}
        </ul>
        {sampleCount > 0 && (
          <p role="status" className="mt-3 rounded-md border border-amber-200 bg-amber-50 text-amber-800 px-3 py-2 text-xs">
            {sampleCount === 1 ? '1 item has an indicative price' : `${sampleCount} items have indicative prices`}, not a live rate. Replace {sampleCount === 1 ? 'it' : 'them'} before the trip can be booked.
          </p>
        )}
      </div>
      <div className="perf-x mx-4" />
      <div className="bg-ink text-white px-5 py-4">
        <div className="flex items-center justify-between text-[13px]">
          <span className="text-white/70">{perHead(itinerary.intake.rooms, itinerary.pricePaise).label}</span>
          <span className="money">{money(perHead(itinerary.intake.rooms, itinerary.pricePaise).paise)}</span>
        </div>
        {canViewCost ? (
          <>
            <div className="mt-2.5 pt-2.5 border-t border-white/15 flex items-end justify-between gap-3">
              <div>
                <p className="label text-white/70">Net price</p>
                <p className="text-[11px] text-white/60 mt-0.5">your cost, before your markup</p>
              </div>
              <span className="money text-[26px] leading-none">{money(itinerary.pricePaise)}</span>
            </div>
            <div className="mt-2 flex items-center justify-between text-[13px]">
              <span className="text-white/70">Customer price</span>
              <span className="money">{money(sellPaise)}</span>
            </div>
          </>
        ) : (
          <div className="mt-2.5 pt-2.5 border-t border-white/15 flex items-end justify-between gap-3">
            <p className="label text-white/70">Customer price</p>
            <span className="money text-[26px] leading-none">{money(itinerary.pricePaise)}</span>
          </div>
        )}
        {lockedNote
          ? <p role="status" className="mt-4 text-[12.5px] text-white/80">{lockedNote}</p>
          : <Button onClick={onSave} className="w-full mt-4">{saveLabel ?? 'Save as proposal'}</Button>}
      </div>
    </div>
  );
}
