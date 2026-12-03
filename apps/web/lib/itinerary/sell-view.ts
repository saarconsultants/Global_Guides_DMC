// Counsellors never see net cost or margin (DECISIONS role matrix, enforced on the server). Every price the
// server sends a counsellor is already at the customer level: each product carries its markup from
// Settings → Sales, else the agency default. Saving turns their trip back into net with the same
// percentages (exact for whole paise), and the server then prices it with the full markup rules.
// Pure: no DB, safe to import anywhere; only the server decides who gets which view.

import type { Activity, ActivityOptionChoice, FlightLeg, Hotel, Itinerary, Stay, Transfer } from './types';
import type { MarkupConfig } from '@/lib/markup';
import { itineraryNetPaise } from './price';

export interface SellPcts { HOTEL: number; TRANSFER: number; ACTIVITY: number; FLIGHT: number; VISA: number; /** The agency's own items: always the default. */ OWN: number }
type Scale = (paise: number) => number;

/** The % each product's lines carry for a counsellor: the product override, else the agency default. */
export function sellPcts(cfg: Pick<MarkupConfig, 'defaultPct' | 'productPct'>): SellPcts {
  const at = (k: Exclude<keyof SellPcts, 'OWN'>) => cfg.productPct[k] ?? cfg.defaultPct;
  return { HOTEL: at('HOTEL'), TRANSFER: at('TRANSFER'), ACTIVITY: at('ACTIVITY'), FLIGHT: at('FLIGHT'), VISA: at('VISA'), OWN: cfg.defaultPct };
}

export const upBy = (pct: number): Scale => (n) => Math.round((n * (100 + pct)) / 100);
export const downBy = (pct: number): Scale => (n) => Math.round((n * 100) / (100 + pct));
// Non-numbers pass through untouched, so price validation still rejects them after scaling.
const num = <T>(v: T, f: Scale): T => (typeof v === 'number' ? (f(v) as T) : v);

export function scaleHotel(h: Hotel, f: Scale): Hotel {
  return {
    ...h, pricePerNightPaise: num(h.pricePerNightPaise, f),
    roomOptions: h.roomOptions?.map((o) => ({
      ...o, pricePerNightPaise: num(o.pricePerNightPaise, f), totalPaise: num(o.totalPaise, f),
      cancellationPolicies: o.cancellationPolicies?.map((c) => ({ ...c, amountPaise: num(c.amountPaise, f) })),
    })),
  };
}

export function scaleTransfer(t: Transfer, f: Scale): Transfer {
  return {
    ...t, pricePaise: num(t.pricePaise, f),
    supplierInfo: t.supplierInfo && {
      ...t.supplierInfo, taxesPaise: num(t.supplierInfo.taxesPaise, f), hourlyPaise: num(t.supplierInfo.hourlyPaise, f),
      extras: t.supplierInfo.extras?.map((x) => ({ ...x, pricePaise: num(x.pricePaise, f) })),
    },
    leamigo: t.leamigo && { ...t.leamigo, extras: t.leamigo.extras?.map((x) => ({ ...x, pricePaise: num(x.pricePaise, f) })) },
  };
}

export function scaleActivityOption(o: ActivityOptionChoice, f: Scale): ActivityOptionChoice {
  return { ...o, pricePaise: num(o.pricePaise, f), perPersonPaise: num(o.perPersonPaise, f), tickets: o.tickets?.map((k) => ({ ...k, unitPaise: num(k.unitPaise, f) })) };
}

export function scaleActivity(a: Activity, f: Scale): Activity {
  return { ...a, pricePaise: num(a.pricePaise, f), perPersonPaise: num(a.perPersonPaise, f), options: a.options?.map((o) => scaleActivityOption(o, f)) };
}

const scaleLeg = (l: FlightLeg, f: Scale): FlightLeg => ({ ...l, totalPaise: num(l.totalPaise, f) });

/** Every price line of a trip, up to the counsellor's customer level or back down to net. Totals are re-added. */
export function scaleItinerary(it: Itinerary, p: SellPcts, dir: 'up' | 'down'): Itinerary {
  const by = dir === 'up' ? upBy : downBy;
  const h = by(p.HOTEL), t = by(p.TRANSFER), a = by(p.ACTIVITY), fl = by(p.FLIGHT), v = by(p.VISA), o = by(p.OWN);
  const stay = (s?: Stay) => s && { ...s, hotel: scaleHotel(s.hotel, h) };
  const act = (x?: Activity) => x && scaleActivity(x, a);
  const out: Itinerary = {
    ...it,
    destinations: (it.destinations ?? []).map((d) => ({ ...d, stay: stay(d.stay), removedStay: stay(d.removedStay) })),
    days: (it.days ?? []).map((d) => ({
      ...d, morning: act(d.morning), afternoon: act(d.afternoon), evening: act(d.evening),
      inclusions: (d.inclusions ?? []).map((i) => (i.kind === 'transfer' ? { ...i, transfer: scaleTransfer(i.transfer, t) } : i.kind === 'own' ? { ...i, item: { ...i.item, pricePaise: num(i.item.pricePaise, o) } } : i)),
    })),
    flights: it.flights && { ...scaleLeg(it.flights, fl), return: it.flights.return && scaleLeg(it.flights.return, fl) },
    visa: (it.visa ?? []).map((x) => ({ ...x, pricePaise: num(x.pricePaise, v) })),
    // The flag, not the saver's role, decides whether saving lowers the lines: a trip left open from before
    // (net) or a role change mid-edit is then never lowered twice or left raised.
    sellLevel: dir === 'up' ? true : undefined,
  };
  const adults = (out.intake?.rooms ?? []).reduce((s, r) => s + r.adults, 0) || 1;
  out.pricePaise = itineraryNetPaise(out);
  out.pricePerAdultPaise = Math.round(out.pricePaise / adults);
  return out;
}

/**
 * The markup a counsellor's builder works with. Their lines already carry the product markups, so only a
 * destination/season rule still moves the total: by the rule's ratio to the agency default, never the % itself.
 * shortcut: exact when no per-product override differs from the default; upgrade to per-product ratios if agencies mix both.
 */
export function counsellorMarkup(cfg: MarkupConfig): MarkupConfig {
  return {
    defaultPct: 0, productPct: {},
    rules: cfg.rules.map((r) => ({ id: r.id, destinations: r.destinations, start: r.start, end: r.end, markupPct: Math.round(((100 + r.markupPct) / (100 + cfg.defaultPct) - 1) * 10000) / 100 })),
  };
}
