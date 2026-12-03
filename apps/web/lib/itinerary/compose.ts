
// Pure function: turn an intake form into a full Itinerary skeleton.
//
// Hotels: by default this falls back to mock inventory (synchronous, fast).
// Callers that want live Hotelbeds inventory should pre-fetch hotels via a
// server action and pass them as `hotelOverrides` keyed by stop index ("0", "1", …) — this
// keeps compose() pure and decouples it from the adapter package.

import type { IntakeForm, Itinerary, Day, Stay, DayInclusion, VisaItem, InsuranceItem, Hotel } from './types';
import { pickHotelForStars, airportToHotelTransfer, hotelToAirportTransfer, interCityTransfer, cityInfo } from './mock-inventory';
import { itineraryNetPaise } from './price';
import { airportPlace } from '@/lib/airport-coords';
import { COUNTRIES } from '@/lib/countries';
import { CITIES } from '@/lib/cities';

const HOTEL_CHECKIN_HOUR = 14;
const HOTEL_CHECKOUT_HOUR = 12;

/** Longest hop (straight line between the two cities' airports) quoted as a road transfer. */
const MAX_DRIVE_KM = 350;

/**
 * Can these two cities sensibly be joined by a car transfer? Anything further, or across a border
 * with no coordinates to check, needs a flight or train the agent arranges.
 * shortcut: straight-line airport distance stands in for road distance; use a routing API if
 * sea crossings under 350 km (e.g. islands) start getting car quotes.
 */
export function drivableBetween(fromCityCode: string, toCityCode: string): boolean {
  const a = cityInfo(fromCityCode), b = cityInfo(toCityCode);
  const pa = airportPlace(a.airportCode), pb = airportPlace(b.airportCode);
  if (!pa || !pb) return !!a.countryCode && a.countryCode === b.countryCode;
  return kmBetween(pa, pb) <= MAX_DRIVE_KM;
}

function kmBetween(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const rad = (x: number) => (x * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude), dLng = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

export function composeItinerary(intake: IntakeForm, hotelOverrides?: Record<string, Hotel>): Itinerary {
  const id = `it_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const startDate = new Date(intake.departureDate);
  const days: Day[] = [];

  // Resolve stays for each destination — prefer live overrides, fall back to sample inventory.
  // A city with no hotel at all still gets its days (the agent adds a hotel in the builder),
  // so later cities keep their dates and the trip keeps its departure day.
  const destinations = intake.destinations.map((d, i) => ({
    ...d,
    stay: undefined as Stay | undefined,
    _hotel: hotelOverrides?.[String(i)] ?? pickHotelForStars(d.cityCode, intake.starRating, intake.rooms.length) as Hotel | undefined,
  }));

  let dayOffset = 0;
  for (let i = 0; i < destinations.length; i++) {
    const dest = destinations[i]!;
    const hotel = dest._hotel;

    if (hotel) {
      const ci = addDays(startDate, dayOffset);
      ci.setUTCHours(HOTEL_CHECKIN_HOUR, 0, 0, 0);   // UTC, so the time reads the same on any server
      const co = addDays(ci, dest.nights);
      co.setUTCHours(HOTEL_CHECKOUT_HOUR, 0, 0, 0);
      dest.stay = { hotel, checkIn: ci.toISOString(), checkOut: co.toISOString() };
    }

    // Day 0 of this city is Arrival, days 1..n-1 are Stay, day n is Departure or Transit
    for (let n = 0; n < dest.nights; n++) {
      const date = addDays(startDate, dayOffset + n);
      const isFirstDayHere = n === 0;
      const isFirstCity    = i === 0;

      let type: Day['type'] = 'stay';
      // Customer-facing text (shown on the shared proposal), so no builder instructions here.
      let narrative = `A free day in ${dest.cityName} to explore at your own pace.`;
      const inclusions: DayInclusion[] = [];

      if (isFirstDayHere && isFirstCity) {
        // arrival into the very first city
        type = 'arrival';
        if (intake.addTransfers && hotel) {
          narrative = `Take the stress out of arrival with a private transfer from ${cityInfo(dest.cityCode).airportName} to your hotel.`;
          inclusions.push({ kind: 'transfer', transfer: airportToHotelTransfer(dest.cityCode, hotel.name) });
        } else {
          narrative = `Arrive in ${dest.cityName} and check in to your hotel.`;
        }
      } else if (isFirstDayHere && !isFirstCity) {
        // arrival from previous city
        type = 'transit';
        const prev = destinations[i - 1]!;
        if (intake.addTransfers && drivableBetween(prev.cityCode, dest.cityCode)) {
          narrative = `Travel from ${prev.cityName} to ${dest.cityName}. Private transfer included.`;
          inclusions.push({ kind: 'transfer', transfer: interCityTransfer(prev.cityCode, dest.cityCode) });
        } else {
          narrative = `Travel from ${prev.cityName} to ${dest.cityName}.`;
        }
      }

      days.push({
        dayNo: dayOffset + n + 1,
        date: ymd(date),
        type,
        cityCode: dest.cityCode,
        cityName: dest.cityName,
        fromCityCode: type === 'transit' ? destinations[i - 1]?.cityCode : undefined,
        fromCityName: type === 'transit' ? destinations[i - 1]?.cityName : undefined,
        narrative,
        inclusions,
        overnightAtHotelId: hotel?.id,
      });
    }

    dayOffset += dest.nights;
  }

  // Append a final Departure day from the last city
  const last = destinations[destinations.length - 1];
  if (last) {
    const lastHotel = last._hotel;
    const date = addDays(startDate, dayOffset);
    const withTransfer = intake.addTransfers && !!lastHotel;
    days.push({
      dayNo: dayOffset + 1,
      date: ymd(date),
      type: 'departure',
      cityCode: last.cityCode,
      cityName: last.cityName,
      narrative: withTransfer
        ? `After breakfast you will be transferred to ${cityInfo(last.cityCode).airportName} to catch your return flight back home.`
        : `Check out and head to ${cityInfo(last.cityCode).airportName} for your flight home.`,
      inclusions: withTransfer ? [{ kind: 'transfer', transfer: hotelToAirportTransfer(last.cityCode, lastHotel!.name) }] : [],
    });
  }

  // Strip helper field used during composition
  for (const d of destinations) delete (d as { _hotel?: Hotel })._hotel;

  // Visa: one row per country the travellers need to enter (not their own country)
  const seen = new Set<string>(intake.nationality ? [intake.nationality.toUpperCase()] : []);
  const visa: VisaItem[] = [];
  for (const d of destinations) {
    const c = cityInfo(d.cityCode);
    if (!c.countryCode || seen.has(c.countryCode)) continue;
    seen.add(c.countryCode);
    visa.push({
      country: countryName(c.countryCode),
      countryCode: c.countryCode,
      description: `${countryName(c.countryCode)} – Tourist Visa Assistance Only – Visa Fees Directly Payable – Tourist / Single Entry`,
      included: false,
    });
  }

  // Travel insurance is not sold (DECISIONS.md): the field stays for old saved trips, never included.
  const insurance: InsuranceItem = { description: '', included: false, pricePaise: 0 };

  // Pricing — sum of all paise components
  const adults = intake.rooms.reduce((s, r) => s + r.adults, 0) || 1;
  const total = itineraryNetPaise({ destinations, days, visa, intake });

  return {
    id,
    createdAt: new Date().toISOString(),
    intake,
    destinations: destinations.map((d) => ({ cityCode: d.cityCode, cityName: d.cityName, nights: d.nights, stay: d.stay })),
    days,
    visa,
    insurance,
    pricePaise: total,
    pricePerAdultPaise: Math.round(total / adults),
    currency: 'INR',
    status: 'draft',
  };
}

/**
 * A package's own day-by-day text (ItineraryTemplate.daysJson, an array of days) replaces the generic
 * text, matched by day number and only where the city is the same. Dates, hotels, transfers, activities
 * and prices stay as composed, so the trip total is unchanged.
 */
export function applyTemplateNarratives(it: Pick<Itinerary, 'days'>, daysJson: string | null | undefined): number {
  let tpl: unknown;
  try { tpl = JSON.parse(daysJson || '[]'); } catch { return 0; }
  if (!Array.isArray(tpl)) return 0;
  let n = 0;
  for (const t of tpl as Array<{ dayNo?: unknown; cityCode?: unknown; narrative?: unknown }>) {
    if (typeof t?.dayNo !== 'number' || typeof t.narrative !== 'string' || !t.narrative.trim()) continue;
    const day = it.days.find((d) => d.dayNo === t.dayNo);
    if (!day || (typeof t.cityCode === 'string' && t.cityCode !== day.cityCode)) continue;
    day.narrative = t.narrative.trim().slice(0, 2000);
    n++;
  }
  return n;
}

// ───────────────── helpers ─────────────────
function addDays(d: Date, n: number): Date {
  const x = new Date(d); x.setDate(x.getDate() + n); return x;
}
function ymd(d: Date): string {
  return d.toISOString().slice(0, 10);
}
function countryName(iso2: string): string {
  const m: Record<string, string> = { NL: 'Netherlands', MV: 'Maldives', PT: 'Portugal', GR: 'Greece', AT: 'Austria', CZ: 'Czechia', HU: 'Hungary', BE: 'Belgium', IE: 'Ireland', IS: 'Iceland', NO: 'Norway', SE: 'Sweden', DK: 'Denmark', FI: 'Finland', PL: 'Poland', HR: 'Croatia', KH: 'Cambodia', MA: 'Morocco', JO: 'Jordan', AZ: 'Azerbaijan', GE: 'Georgia', BT: 'Bhutan', SC: 'Seychelles', AR: 'Argentina', BR: 'Brazil', MX: 'Mexico', PE: 'Peru' };
  return m[iso2] ?? COUNTRIES.find((c) => c.code === iso2)?.name ?? CITIES.find((c) => c.countryCode === iso2)?.country ?? iso2;
}
