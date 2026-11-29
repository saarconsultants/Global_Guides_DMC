'use client';
import { useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toast';
import { Check } from 'lucide-react';
import type { FlightOffer } from '@gg/tripjack';
import type { FlightLeg, CabinClass } from '@/lib/itinerary/types';
import { encodeRooms, MAX_ADULTS, MAX_CHILDREN } from '@/lib/hotels/occupancy';

export const FLIGHT_HANDOFF_KEY = 'gg-pending-flight';
export type FlightLegKind = 'outbound' | 'return';

export function SelectFlightButton({ offer, returnTo, cabin, leg = 'outbound' }: { offer: FlightOffer; returnTo?: string; cabin: CabinClass; leg?: FlightLegKind }) {
  const router = useRouter();
  const params = useSearchParams();
  const [busy, setBusy] = useState(false);

  function pick() {
    const selection: FlightLeg = {
      segments: offer.segments.map((s) => ({
        airlineCode: s.airlineCode,
        airlineName: s.airlineName,
        flightNumber: s.flightNumber,
        fromIATA: s.departureAirport.code,
        toIATA: s.arrivalAirport.code,
        departureAt: s.departureAt,
        arrivalAt: s.arrivalAt,
      })),
      totalPaise: offer.fare.totalPaise,
      cabin,
    };

    if (!returnTo) {
      // Standalone search: start a new trip to this flight's destination, leaving from its departure
      // airport on its date, for the searched travellers. The fare waits in sessionStorage as 'new';
      // /itinerary/new rewrites it to the new trip's id and the builder attaches it.
      const first = offer.segments[0]!;
      const last = offer.segments[offer.segments.length - 1]!;
      const qs = new URLSearchParams({
        // A code, not the supplier's city text: the new-trip page maps city and airport codes.
        dest: last.arrivalAirport.cityCode || last.arrivalAirport.code,
        from: first.departureAirport.code,
      });
      if (first.departureAt) qs.set('date', first.departureAt.slice(0, 10));
      const adults = parseInt(params.get('adults') ?? '', 10);
      const children = parseInt(params.get('children') ?? '', 10) || 0;
      // Flights carry no child ages: the trip starts at age 8 (the hotel search default), editable on the next page.
      if (adults > 0 && adults <= MAX_ADULTS) qs.set('occ', encodeRooms([{ adults, children: Math.min(MAX_CHILDREN, children), childAges: Array.from({ length: Math.min(MAX_CHILDREN, children) }, () => 8) }]));
      else if (adults > 0) qs.set('adults', String(adults));
      try { sessionStorage.setItem(FLIGHT_HANDOFF_KEY, JSON.stringify({ itineraryId: 'new', leg: 'outbound', selection })); } catch { /* add it from the trip's Flights section */ }
      setBusy(true);
      router.push(`/itinerary/new?${qs.toString()}` as any);
      return;
    }

    setBusy(true);
    try {
      sessionStorage.setItem(FLIGHT_HANDOFF_KEY, JSON.stringify({ itineraryId: returnTo, leg, selection }));
      toast.success(`${leg === 'return' ? 'Return' : 'Outbound'} flight selected`, 'Attaching to your itinerary…');
      router.push(`/itinerary/${returnTo}/customize`);
    } catch {
      setBusy(false);
      toast.error('Could not save selection', 'Your browser blocked this step. Please try again.');
    }
  }

  return (
    <Button onClick={pick} disabled={busy} className="gap-1.5 w-full mt-1">
      {busy ? <><Check className="w-4 h-4" />Selected</> : returnTo ? 'Select' : 'Plan a trip on this route'}
    </Button>
  );
}
