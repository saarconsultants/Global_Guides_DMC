// Offline-contract stays (hotel id CR-…, Admin › Contracts): booked ON REQUEST.
// The price check re-prices the chosen rate from the live contract. At confirm the wallet is charged
// and the item is saved PENDING; Global Guides asks the resort, then settles it in Admin › Bookings
// (Booked → voucher; Not booked → automatic refund). No supplier system is called.

import { CONTRACT_PREFIX, priceContractRate } from '@/lib/contracts/store';
import type { Itinerary } from '@/lib/itinerary/types';
import type { GuestsInput, HotelQuote } from './hotelbeds';

export const AWAITING_RESORT = 'Awaiting confirmation from the resort (usually within 48 hours).';
const ymd = (d: string) => d.slice(0, 10);

export async function prepareContractStays(it: Itinerary): Promise<{ hotels: HotelQuote[]; problems: Array<{ cityName: string; hotelName: string; reason: string }> }> {
  const out = { hotels: [] as HotelQuote[], problems: [] as Array<{ cityName: string; hotelName: string; reason: string }> };
  await Promise.all(it.destinations.map(async (d) => {
    const h = d.stay?.hotel;
    if (!h || !h.id.startsWith(CONTRACT_PREFIX)) return;
    const checkIn = ymd(d.stay!.checkIn), checkOut = ymd(d.stay!.checkOut);
    const r = h.rateKey ? await priceContractRate(h.rateKey, { checkIn, checkOut, rooms: it.intake.rooms, nationality: it.intake.nationality }) : { ok: false as const, reason: 'Choose the room again with Change room.' };
    if (!r.ok) { out.problems.push({ cityName: d.cityName, hotelName: h.name, reason: r.reason }); return; }
    const quoted = h.pricePerNightPaise * d.nights;
    const c = r.contract, o = r.option;
    out.hotels.push({
      supplier: 'CONTRACT',
      cityCode: d.cityCode, cityName: d.cityName, hotelId: h.id, hotelCode: 0, hotelName: h.name, address: h.address,
      checkIn, checkOut,
      rates: [{
        rateKey: h.rateKey!, rateType: 'BOOKABLE', roomName: o.roomName, board: o.transfer ? `${o.mealLabel} · ${o.transfer}` : o.mealLabel,
        rooms: it.intake.rooms.length, adults: it.intake.rooms.reduce((s, x) => s + x.adults, 0), childAges: it.intake.rooms.flatMap((x) => x.childAges ?? []),
        roomIndexes: it.intake.rooms.map((_, i) => i), netAmount: o.totalUsd, currency: 'USD', netPaise: r.totalPaise,
        cancellationPolicies: [],
        rateComments: [AWAITING_RESORT, c.cancellation && `Cancellation: ${c.cancellation}`, ...c.inclusions.map((x) => `Includes: ${x}`)].filter(Boolean).join('\n'),
        promotions: o.offer ? [o.offer] : undefined,
      }],
      netPaise: r.totalPaise, quotedPaise: quoted,
      priceChangePct: quoted > 0 ? Math.round(((r.totalPaise - quoted) / quoted) * 1000) / 10 : 0,
      sameRoomAndBoard: true,
      contract: { id: r.id, netUsd: o.totalUsd, lines: o.lines },
    });
  }));
  return out;
}

export interface SupplierContractBooking {
  supplier: 'CONTRACT';
  /** PENDING until staff hear back from the resort and settle it in Admin › Bookings. */
  status: 'CONFIRMED' | 'PENDING' | 'FAILED' | 'CANCELLED';
  cityName: string; hotelId: string; hotelName: string; address: string; checkIn: string; checkOut: string;
  netPaise: number;
  chargedPaise?: number;
  quotedPaise?: number;
  reference?: string;              // the resort's confirmation number, entered by staff
  contractId: string; rateKey: string; roomName: string; board: string; netUsd: number;
  guests: string[];
  error?: string;
  cancellation?: { at: string; feePaise: number; refundPaise: number };
}

const full = (p: { title?: string; name: string; surname: string }) => [p.title, p.name, p.surname].filter(Boolean).join(' ').trim();

export function contractRow(q: HotelQuote, guests: GuestsInput): SupplierContractBooking {
  const rate = q.rates[0]!;
  return {
    supplier: 'CONTRACT', status: 'PENDING', error: AWAITING_RESORT,
    cityName: q.cityName, hotelId: q.hotelId, hotelName: q.hotelName, address: q.address, checkIn: q.checkIn, checkOut: q.checkOut,
    netPaise: q.netPaise, contractId: q.contract!.id, rateKey: rate.rateKey, roomName: rate.roomName, board: rate.board, netUsd: q.contract!.netUsd,
    guests: (guests?.rooms ?? []).flatMap((r) => [...r.adults, ...r.children]).map(full).filter(Boolean),
  };
}

/** Staff email: what to request from the resort. Guest names stay out of email (Admin › Bookings shows them). */
export function contractRequestText(code: string, bookingId: string, rows: SupplierContractBooking[], rooms: Itinerary['intake']['rooms']): string {
  return [
    `Booking ${code} (id ${bookingId}) has contract stays to request from the resort. The agency's wallet has been charged.`,
    `Party: ${rooms.map((r, i) => `room ${i + 1}: ${r.adults} adult${r.adults > 1 ? 's' : ''}${r.childAges?.length ? `, children aged ${r.childAges.join(', ')}` : ''}`).join(' · ')}`,
    '',
    ...rows.flatMap((h) => [
      `${h.hotelName}: ${h.roomName}, ${h.board}`,
      `  ${h.checkIn} → ${h.checkOut} · net USD ${h.netUsd.toFixed(2)} · contract ${h.contractId}`,
    ]),
    '',
    'Guest names are on the booking in Admin › Bookings.',
    'When the resort answers, settle each stay in Admin › Bookings: Booked (enter the resort confirmation number) or Not booked (the agency is refunded automatically).',
  ].join('\n');
}
