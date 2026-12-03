'use client';
// "Net cost / Customer price" on the search screens, for quoting while the customer is watching.
// The choice is remembered in this browser. Without a provider (e.g. inside the builder) prices stay net.
import { createContext, useContext, useEffect, useState } from 'react';
import { useMoney } from '@/components/providers/currency-provider';
import { searchPct, withMarkup, type SearchProduct } from '@/lib/search/price-math';
import type { SearchPriceView } from '@/lib/search/sell-markups';

const KEY = 'gg-search-price-view';
const Ctx = createContext<{ view: SearchPriceView | null; customer: boolean; setCustomer: (v: boolean) => void; trip?: SearchTrip; setTrip: (t: SearchTrip) => void }>({ view: null, customer: false, setCustomer: () => {}, setTrip: () => {} });
/** Where and when the results are for, so destination and season rules can apply. */
export interface SearchTrip { codes: string[]; date?: string }

export function PriceViewProvider({ view, trip: searched, children }: { view: SearchPriceView; trip?: SearchTrip; children: React.ReactNode }) {
  const [own, setTrip] = useState<SearchTrip>();
  const trip = searched ?? own;
  const [pref, setPref] = useState(false);
  useEffect(() => { try { setPref(localStorage.getItem(KEY) === 'customer'); } catch { /* storage blocked: net */ } }, []);
  const setCustomer = (v: boolean) => { setPref(v); try { localStorage.setItem(KEY, v ? 'customer' : 'net'); } catch { /* not remembered */ } };
  return <Ctx.Provider value={{ view, customer: !view.canSeeNet || pref, setCustomer, trip, setTrip }}>{children}</Ctx.Provider>;
}

/** Formatter for one product's prices, plus whether it is showing the customer price. */
export function useSearchMoney(product: SearchProduct) {
  const money = useMoney();
  const { view, customer, trip } = useContext(Ctx);
  const pct = customer && view ? searchPct(view, product, trip) : 0;
  // canSeeNet false (counsellor): never show net cost or the markup percentage.
  return { fmt: (paise: number | bigint) => money(withMarkup(paise, pct)), customer, canSeeNet: view?.canSeeNet ?? true };
}

/** For screens that search in the browser: tell the prices where and when. */
export const useSetSearchTrip = () => useContext(Ctx).setTrip;

/** A price on a server-rendered card that follows the switch. */
export function SearchPrice({ paise, product }: { paise: number; product: SearchProduct }) {
  return <>{useSearchMoney(product).fmt(paise)}</>;
}

/** The label above a price: the net wording, or "Customer price (est.)". */
export function SearchPriceLabel({ product, net }: { product: SearchProduct; net: string }) {
  const { customer } = useSearchMoney(product);
  return <>{customer ? 'Customer price (est.)' : net}</>;
}

export function PriceViewToggle() {
  const { view, customer, setCustomer } = useContext(Ctx);
  if (!view?.canSeeNet) return null;
  return (
    <div role="group" aria-label="Prices shown" className="inline-flex rounded-md border border-border bg-surface p-0.5"
      title="Customer price adds your markup from Settings, Sales, including a matching destination or season rule.">
      {[{ v: false, l: 'Net cost' }, { v: true, l: 'Customer price' }].map((o) => (
        <button key={o.l} type="button" aria-pressed={customer === o.v} onClick={() => setCustomer(o.v)}
          className={`min-h-9 px-3 rounded-[5px] text-[13px] font-semibold transition-colors ${customer === o.v ? 'bg-ink text-white' : 'text-ink-soft hover:text-ink'}`}>{o.l}</button>
      ))}
    </div>
  );
}
