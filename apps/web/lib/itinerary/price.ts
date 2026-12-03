// The one place a trip's supplier-net price is added up. Pure: safe on the server and in the browser.
// The builder store uses it for the on-screen total; the server uses it to price proposals
// (lib/db/proposals.ts priceProposal) and to work out the wallet debit (lib/bookings/confirm.ts),
// so a price sent by the browser is never trusted.
//
// Rules (DECISIONS.md):
// - Travel insurance is never charged (old saved trips may still carry it: ignored).
// - Visa is charged only when the agency sets Agency.visaFeePaise > 0: fee x travellers x included visas.
//   The server always passes the agency's fee; the browser store passes nothing and adds the visa
//   line prices it holds (display only).
// - Flights are part of the customer quote (FlightLeg.totalPaise is the whole party's fare) but are
//   NOT charged to the wallet: the agency tickets them.

import type { Itinerary } from './types';

type PricedTrip = Pick<Itinerary, 'destinations' | 'days' | 'visa' | 'flights' | 'intake'>;

export interface PriceOptions {
  /** Agency.visaFeePaise (per traveller per visa). Pass it on the server; omit in the browser. */
  visaFeePaise?: number | bigint;
}

export interface PriceBreakdown {
  stays: number; transfers: number; activities: number; flights: number; visa: number;
  /** The agency's own items: quoted to the customer, never paid from the wallet. */
  own: number;
  /** Supplier-net total of the trip: what markup is added to. */
  total: number;
  /** The part paid from the agency wallet at booking: stays + transfers + activities. */
  wallet: number;
}

/** Thrown by validateItineraryPrices. The message is safe to show the agent. */
export class ItineraryPriceError extends Error {
  constructor(message = 'This trip has a price that is not valid. Reload the page and try again.') { super(message); this.name = 'ItineraryPriceError'; }
}

const ok = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;

export function travellerCount(it: Pick<Itinerary, 'intake'>): number {
  return (it.intake?.rooms ?? []).reduce((s, r) => s + (r.adults || 0) + (r.children || 0), 0);
}

/** Every priced line a non-negative safe integer (paise), nights a non-negative integer. Throws ItineraryPriceError. */
export function validateItineraryPrices(it: PricedTrip): void {
  for (const d of it.destinations ?? []) {
    if (!ok(d.nights)) throw new ItineraryPriceError();
    if (d.stay && !ok(d.stay.hotel?.pricePerNightPaise)) throw new ItineraryPriceError();
  }
  for (const day of it.days ?? []) {
    for (const inc of day.inclusions ?? []) {
      if (inc.kind === 'transfer' && !ok(inc.transfer?.pricePaise)) throw new ItineraryPriceError();
      if (inc.kind === 'own' && (!ok(inc.item?.pricePaise) || typeof inc.item.name !== 'string' || !inc.item.name.trim() || inc.item.name.length > 120)) throw new ItineraryPriceError();
    }
    for (const slot of ['morning', 'afternoon', 'evening'] as const) {
      const act = day[slot];
      if (act && !ok(act.pricePaise)) throw new ItineraryPriceError();
    }
  }
  for (const v of it.visa ?? []) if (v.included && v.pricePaise != null && !ok(v.pricePaise)) throw new ItineraryPriceError();
  if (it.flights) {
    if (!ok(it.flights.totalPaise)) throw new ItineraryPriceError();
    if (it.flights.return && !ok(it.flights.return.totalPaise)) throw new ItineraryPriceError();
  }
  if (!Number.isSafeInteger(itineraryPriceBreakdown(it).total)) throw new ItineraryPriceError();
}

/** Line-by-line supplier-net totals in paise. Does not validate: call validateItineraryPrices first on untrusted input. */
export function itineraryPriceBreakdown(it: PricedTrip, opts: PriceOptions = {}): PriceBreakdown {
  let stays = 0, transfers = 0, activities = 0, flights = 0, visa = 0, own = 0;
  for (const d of it.destinations ?? []) if (d.stay) stays += d.stay.hotel.pricePerNightPaise * d.nights;
  for (const day of it.days ?? []) {
    for (const inc of day.inclusions ?? []) { if (inc.kind === 'transfer') transfers += inc.transfer.pricePaise; else if (inc.kind === 'own') own += inc.item.pricePaise; }
    for (const slot of ['morning', 'afternoon', 'evening'] as const) {
      const act = day[slot]; if (act) activities += act.pricePaise;
    }
  }
  const included = (it.visa ?? []).filter((v) => v.included);
  if (opts.visaFeePaise !== undefined) visa = Number(opts.visaFeePaise) > 0 ? Number(opts.visaFeePaise) * travellerCount(it) * included.length : 0;
  else for (const v of included) visa += v.pricePaise ?? 0;
  if (it.flights) flights = it.flights.totalPaise + (it.flights.return?.totalPaise ?? 0);
  const wallet = stays + transfers + activities;
  return { stays, transfers, activities, flights, visa, own, total: wallet + flights + visa + own, wallet };
}

/** Supplier-net total of the trip in paise (what the agency markup goes on). */
export function itineraryNetPaise(it: PricedTrip, opts: PriceOptions = {}): number {
  return itineraryPriceBreakdown(it, opts).total;
}

/** The amount the agency wallet pays at booking, before supplier price changes (stays + transfers + activities). */
export function itineraryWalletPaise(it: PricedTrip): number {
  return itineraryPriceBreakdown(it).wallet;
}

/**
 * What the agency wallet is charged when a saved proposal is booked (paise, bigint):
 * stays + transfers + activities, moved by each live supplier price change (a rise the agent accepted
 * is added, a fall is passed on: DECISIONS "the agent pays the actual supplier price"), and never less than
 * what the live suppliers are about to charge (sum of quote netPaise). Flights, visa and insurance are
 * not paid from the wallet. The stored Proposal.netCostPaise still counts, minus those parts, so a row
 * saved before the server priced trips is never debited less than it recorded.
 * The caller refuses a result below 0, or 0 when live items are being booked.
 */
export function walletDebitPaise(args: {
  it: PricedTrip & Pick<Itinerary, 'insurance'>;
  storedNetPaise: bigint;
  visaFeePaise: number | bigint;
  quotes: Array<{ netPaise: number; quotedPaise: number }>;
}): bigint {
  const { it, storedNetPaise, visaFeePaise, quotes } = args;
  const change = quotes.reduce((s, q) => s + (q.netPaise - q.quotedPaise), 0);
  const liveNet = quotes.reduce((s, q) => s + q.netPaise, 0);
  const lines = itineraryPriceBreakdown(it);
  // The stored net may hold visa as line prices (old rows) or as the agency fee (new rows): take out the larger.
  const visaStored = Math.max(lines.visa, itineraryPriceBreakdown(it, { visaFeePaise }).visa);
  const insuranceStored = it.insurance?.included && ok(it.insurance.pricePaise) ? it.insurance.pricePaise : 0;
  const storedWallet = storedNetPaise - BigInt(lines.flights + visaStored + insuranceStored + lines.own);
  let net = (storedWallet > BigInt(lines.wallet) ? storedWallet : BigInt(lines.wallet)) + BigInt(change);
  if (net < BigInt(liveNet)) net = BigInt(liveNet);
  return net;
}
