'use server';
// Compose an itinerary server-side, pulling live hotel inventory (every live hotel supplier) for
// each destination before delegating to the (pure, sync) composeItinerary function.
//
// Strategy:
//   Hotels    — per destination, live availability → pick median by price matching the requested
//               star rating. Falls back to sample hotels.
//   Transfers — after compose, lib/itinerary/enrich-transfers swaps placeholder transfers for live
//               Hotelbeds / Leamigo quotes where it can.

import { searchLiveHotels, anyHotelSupplierLive } from '@/lib/hotels/live';
import { composeItinerary, applyTemplateNarratives } from '@/lib/itinerary/compose';
import { db } from '@/lib/db/client';
import { itineraryNetPaise } from '@/lib/itinerary/price';
import { enrichTransfers } from '@/lib/itinerary/enrich-transfers';
import { requireAgency } from '@/lib/auth/ctx';
import { checkPermission } from '@/lib/auth/permissions';
import { todayIST } from '@/lib/format';
import { scaleItinerary } from '@/lib/itinerary/sell-view';
import { counsellorSellPcts } from '@/lib/search/sell-markups';
import type { Hotel, IntakeForm, Itinerary } from '@/lib/itinerary/types';

const HOTEL_CHECKIN_HOUR = 14;
const HOTEL_CHECKOUT_HOUR = 12;
// Each live stage gets its own budget, so a slow transfer quote never throws away the live hotels.
const HOTEL_BUDGET_MS = 6_000;
const TOTAL_BUDGET_MS = 9_000;
const SLOW_WARNING = 'Live prices were slow, so some items use sample prices. Replace them before you send the proposal.';

/** Why this intake can't be built, or null. Bounds every supplier fan-out. */
function intakeProblem(intake: IntakeForm): string | null {
  const ds = intake?.destinations;
  if (!Array.isArray(ds) || ds.length < 1 || ds.length > 8) return 'Pick between 1 and 8 cities.';
  if (ds.some((d) => typeof d?.cityCode !== 'string' || !d.cityCode || d.cityCode.length > 8 || !Number.isInteger(d.nights) || d.nights < 1 || d.nights > 30)) return 'Each city needs between 1 and 30 nights.';
  // A city may come back later in the trip (Bangkok, Pattaya, Bangkok), but not twice in a row.
  if (ds.some((d, i) => i > 0 && d.cityCode === ds[i - 1]!.cityCode)) return 'The same city is listed twice in a row. Add the nights to one of them instead.';
  const rooms = intake.rooms;
  if (!Array.isArray(rooms) || rooms.length < 1 || rooms.length > 5) return 'Pick between 1 and 5 rooms.';
  if (rooms.some((r) => !Number.isInteger(r?.adults) || r.adults < 1 || r.adults > 9 || !Number.isInteger(r.children ?? 0) || (r.children ?? 0) < 0 || (r.children ?? 0) > 6)) return 'Each room needs 1 to 9 adults and up to 6 children.';
  if (rooms.some((r) => r.childAges != null && (!Array.isArray(r.childAges) || r.childAges.some((a) => !Number.isInteger(a) || a < 0 || a > 17)))) return 'Each child\u2019s age must be between 0 and 17.';
  if (intake.nationality && !/^[A-Z]{2}$/.test(intake.nationality)) return 'Pick the travellers\u2019 nationality.';
  if (typeof intake.departureDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(intake.departureDate)) return 'Pick a departure date.';
  if (intake.departureDate < todayIST()) return 'The departure date is in the past. Pick a later date.';
  return null;
}

/** For server code that already knows who is asking (AI planner). Throws on a bad intake. */
export async function composeItineraryAction(intake: IntakeForm): Promise<Itinerary> {
  await requireAgency();   // outside any try: a sign-in redirect must not turn into sample data
  const bad = intakeProblem(intake);
  if (bad) throw new Error(bad);
  return composeWithLive(intake);
}

/** For the New trip form: a plain-English error instead of a thrown one. `templateId`: started from a package. */
export async function buildTripAction(intake: IntakeForm, opts?: { templateId?: string }): Promise<{ ok: true; itinerary: Itinerary } | { ok: false; error: string }> {
  const perm = await checkPermission('trip.build');
  if (!perm.ok) return { ok: false, error: perm.error };
  const bad = intakeProblem(intake);
  if (bad) return { ok: false, error: bad };
  try {
    const itinerary = await composeWithLive(intake);
    if (typeof opts?.templateId === 'string' && opts.templateId) {
      // The package's own day-by-day text (published packages only).
      const tpl = await db.itineraryTemplate.findFirst({ where: { id: opts.templateId, published: true }, select: { daysJson: true } });
      applyTemplateNarratives(itinerary, tpl?.daysJson);
    }
    // Counsellors get customer-level prices only (lib/itinerary/sell-view).
    const pcts = await counsellorSellPcts(perm.actor);
    return { ok: true, itinerary: pcts ? scaleItinerary(itinerary, pcts, 'up') : itinerary };
  } catch (e) {
    console.error('[compose] build failed', e);
    return { ok: false, error: 'We couldn\u2019t build this trip just now. Please try again in a minute.' };
  }
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, Math.max(0, ms)));

async function composeWithLive(intake: IntakeForm): Promise<Itinerary> {
  const started = Date.now();
  const overrides: Record<string, Hotel> = {};
  let slow = false;

  if (anyHotelSupplierLive()) {
    // Walk destinations, fetching live hotels in parallel — but with realistic
    // check-in/out per destination based on the running day offset.
    const startDate = new Date(intake.departureDate);
    let dayOffset = 0;

    const fetches = intake.destinations.map((d) => {
      const ci = addDays(startDate, dayOffset);
      ci.setUTCHours(HOTEL_CHECKIN_HOUR, 0, 0, 0);
      const co = addDays(ci, d.nights);
      co.setUTCHours(HOTEL_CHECKOUT_HOUR, 0, 0, 0);
      dayOffset += d.nights;
      return {
        cityCode: d.cityCode,
        checkIn: ci.toISOString().slice(0, 10),
        checkOut: co.toISOString().slice(0, 10),
      };
    });

    // Keep whatever has arrived when the hotel budget runs out; a city still waiting gets no override.
    const found: Array<Hotel[] | undefined> = fetches.map(() => undefined);
    const all = Promise.allSettled(
      fetches.map((f, i) =>
        searchLiveHotels({
          cityCode: f.cityCode,
          checkIn: f.checkIn,
          checkOut: f.checkOut,
          rooms: intake.rooms.map((r) => ({ adults: r.adults, children: r.children, childAges: r.childAges })),
          minStars: intake.starRating,
          nationality: intake.nationality,
          fast: true,
        }).then((r) => { found[i] = r.hotels; }),
      ),
    );
    const done = await Promise.race([all.then(() => true), sleep(HOTEL_BUDGET_MS).then(() => false)]);
    if (!done) slow = true;

    for (let i = 0; i < fetches.length; i++) {
      const hotels = found[i];
      if (!hotels?.length) continue;
      const star = intake.starRating;
      // Filter to requested star tier; if no exact matches, take 4★+, then anything 3★+.
      const filtered =
        star && hotels.some((h) => h.stars === star) ? hotels.filter((h) => h.stars === star) :
        hotels.some((h) => h.stars >= 4) ? hotels.filter((h) => h.stars >= 4) :
        hotels;
      const sorted = [...filtered].sort((a, b) => a.pricePerNightPaise - b.pricePerNightPaise);
      overrides[String(i)] = sorted[Math.floor(sorted.length / 2)]!;   // per stop: a city can be visited twice
    }
  }

  const itinerary = composeItinerary(intake, overrides);

  // Transfers: swap placeholders for live quotes (lib/itinerary/enrich-transfers); quotes that miss the
  // remaining budget stay sample placeholders.
  const adults = intake.rooms.reduce((s, r) => s + r.adults, 0) || 1;
  if (intake.addTransfers) {
    const r = await enrichTransfers(itinerary, { deadline: Date.now() + Math.max(2_000, TOTAL_BUDGET_MS - (Date.now() - started)) });
    if (r.timedOut) slow = true;
  }

  // Recompute totals since transfer prices changed
  const total = itineraryNetPaise(itinerary);
  itinerary.pricePaise = total;
  itinerary.pricePerAdultPaise = Math.round(total / adults);
  if (slow) itinerary.warnings = [SLOW_WARNING];
  return itinerary;
}

function addDays(d: Date, n: number): Date {
  const x = new Date(d); x.setDate(x.getDate() + n); return x;
}
