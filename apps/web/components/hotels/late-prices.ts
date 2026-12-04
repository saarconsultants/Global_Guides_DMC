'use client';
// Hotel prices the supplier sends after a list is on screen (Unifystays prices slowly).
// The search returns pendingSearchIds; this asks /api/hotel-prices until they are done.
import { useEffect, useState } from 'react';

export type LatePriceSearch = { searchIds: string[]; checkIn: string; checkOut: string };
type LatePrice = { pricePerNightPaise: number; refundable: boolean };
const LATE_EVERY_MS = 3_000;
const LATE_FOR_MS = 45_000;

/** Prices the supplier sends after the list is on screen. Stops when the supplier is done or after LATE_FOR_MS. */
export function useLatePrices(late: LatePriceSearch | undefined) {
  const [prices, setPrices] = useState<Record<string, LatePrice>>({});
  const [loading, setLoading] = useState(!!late);
  const key = late ? late.searchIds.join(',') : '';
  useEffect(() => {
    if (!late) { setLoading(false); return; }
    let stop = false;
    const until = Date.now() + LATE_FOR_MS;
    setPrices({});   // a new search: never carry prices over from other dates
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
