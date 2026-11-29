'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Plus } from 'lucide-react';
import { encodeRooms } from '@/lib/hotels/occupancy';
import type { Hotel, Room } from '@/lib/itinerary/types';

/** sessionStorage key: the hotel picked on /hotels, put into the trip /itinerary/new builds. */
export const HOTEL_HANDOFF_KEY = 'gg-pending-hotel';

/**
 * Starts a new trip for this hotel's city with the searched dates and guests (every room, with
 * children). A priced hotel is handed to the builder and becomes the trip's stay in that city;
 * an unpriced one only seeds the city, and the builder picks a hotel.
 */
export function SelectHotelButton({ hotel, checkin, nights, adults, rooms }: {
  hotel: Hotel; checkin?: string; nights: number; adults?: string; rooms?: Room[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const carry = !hotel.needsPriceCheck && hotel.pricePerNightPaise > 0;
  function start() {
    const qs = new URLSearchParams({ dest: hotel.cityCode, nights: String(nights) });
    if (checkin) qs.set('date', checkin);
    if (rooms?.length) qs.set('occ', encodeRooms(rooms));
    else if (adults) qs.set('adults', adults);
    try {
      if (carry) sessionStorage.setItem(HOTEL_HANDOFF_KEY, JSON.stringify({ cityCode: hotel.cityCode, hotel }));
      else sessionStorage.removeItem(HOTEL_HANDOFF_KEY);
    } catch { /* storage blocked: the trip still starts for this city */ }
    setBusy(true);
    router.push(`/itinerary/new?${qs.toString()}` as any);
  }
  return (
    <Button variant="secondary" className="mt-2 w-full gap-1.5" onClick={start} disabled={busy}
      aria-label={carry ? `Start a trip with ${hotel.name}, for these dates and guests` : `Plan a trip in this city for these dates and guests`}>
      <Plus className="w-4 h-4" />{carry ? 'Start a trip with this hotel' : 'Plan a trip here'}
    </Button>
  );
}
