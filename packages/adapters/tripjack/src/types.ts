// Public, normalized types — the rest of the app talks in these.
// Internal Tripjack abbreviation shapes stay private to this package.

export type Cabin = 'ECONOMY' | 'PREMIUM_ECONOMY' | 'BUSINESS' | 'FIRST';

export interface Leg {
  fromIATA: string;        // 'DEL'
  toIATA: string;          // 'DXB'
  date: string;            // 'YYYY-MM-DD'
}

export interface FlightSearchInput {
  legs: Leg[];
  adults: number;
  children: number;
  infants: number;
  cabin: Cabin;
  directOnly?: boolean;
  preferredAirlines?: string[];
  /** Tripjack fare type: REGULAR (default), STUDENT, SENIOR_CITIZEN… */
  fareType?: string;
}

export interface Airport {
  code: string;
  name?: string;
  cityCode?: string;
  city?: string;
  country?: string;
  countryCode?: string;
  terminal?: string;
}

export interface Segment {
  id: string;
  airlineCode: string;
  airlineName: string;
  isLcc: boolean;
  flightNumber: string;
  equipment?: string;
  departureAirport: Airport;
  arrivalAirport: Airport;
  departureAt: string;     // ISO
  arrivalAt: string;       // ISO
  durationMin: number;
}

/** Whole-party amounts: every traveller searched (adults, children, infants) is included. */
export interface FareBreakup {
  /** Whole party (all adults, children and infants searched), like the two below. */
  baseFarePaise: number;
  taxesPaise: number;
  totalPaise: number;
  /** One adult's fare, for display beside the party total. */
  perAdultPaise?: number;
  currency: 'INR';
  /** Passengers the totals cover. */
  travellers?: number;
}

export interface FlightOffer {
  priceId: string;          // Tripjack price id (no repricing or ticketing is wired)
  segments: Segment[];
  /** A return ticket: the way back. The fare covers both directions. */
  returnSegments?: Segment[];
  refundable: boolean;
  cabin: Cabin;
  fare: FareBreakup;
  baggage?: string;
  fareType: string;          // 'REGULAR' etc.
}

export interface FlightSearchResult {
  searchedAt: string;
  offers: FlightOffer[];
  source: 'live' | 'mock';
}
