'use client';
import { useMemo, useState } from 'react';
import { EmptyState } from '@/components/ui/empty-state';

/** One fare card rendered on the server, with what the list sorts and filters on. */
export interface OfferRow {
  id: string;
  totalPaise: number;
  durationMin: number;
  departAt: string;
  stops: number;
  refundable: boolean;
  card: React.ReactNode;
}

type Sort = 'price' | 'duration' | 'depart';
const selectCls = 'h-10 rounded-md border border-border bg-surface px-2 text-sm';

/** Sort and narrow the fares already found, without searching again. */
export function OfferSort({ rows, children }: { rows: OfferRow[]; children?: React.ReactNode }) {
  const [sort, setSort] = useState<Sort>('price');
  const [nonStop, setNonStop] = useState(false);
  const [refundable, setRefundable] = useState(false);
  const shown = useMemo(() => {
    const keep = rows.filter((r) => (!nonStop || r.stops === 0) && (!refundable || r.refundable));
    return keep.sort((a, b) => sort === 'duration' ? a.durationMin - b.durationMin || a.totalPaise - b.totalPaise
      : sort === 'depart' ? a.departAt.localeCompare(b.departAt) || a.totalPaise - b.totalPaise
      : a.totalPaise - b.totalPaise);
  }, [rows, sort, nonStop, refundable]);
  const toggle = (label: string, on: boolean, set: (v: boolean) => void) => (
    <button type="button" aria-pressed={on} onClick={() => set(!on)}
      className={`h-10 px-3 rounded-md border text-sm font-medium transition-colors ${on ? 'border-crimson-700 bg-crimson-50 text-crimson-700' : 'border-border bg-surface text-ink-soft hover:border-border-strong'}`}>{label}</button>
  );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-[rgb(var(--text-secondary))]" aria-live="polite">
          <span className="font-bold text-ink tnum">{shown.length}</span>{shown.length !== rows.length ? ` of ${rows.length}` : ''} fares
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {children}
          <select aria-label="Sort fares" className={selectCls} value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            <option value="price">Cheapest first</option>
            <option value="duration">Shortest first</option>
            <option value="depart">Earliest departure</option>
          </select>
          {toggle('Non-stop only', nonStop, setNonStop)}
          {toggle('Refundable only', refundable, setRefundable)}
        </div>
      </div>
      {shown.length === 0 && <EmptyState dense title="No fares match" body="Include flights with stops or non-refundable fares." secondary={{ label: 'Show all fares', onClick: () => { setNonStop(false); setRefundable(false); } }} />}
      {shown.map((r) => <div key={r.id}>{r.card}</div>)}
    </div>
  );
}
