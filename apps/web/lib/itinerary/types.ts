// Itinerary domain types. Mirrors discovery/02-itinerary-builder.md §State.

export type StarRating = 3 | 4 | 5;
export type CabinClass = 'ECONOMY' | 'PREMIUM_ECONOMY' | 'BUSINESS' | 'FIRST';
export type DayType = 'arrival' | 'stay' | 'transit' | 'departure';
export type TransferVehicle = 'PRIVATE_PREMIUM' | 'PRIVATE' | 'SHARED';
export type Currency = 'INR';

export interface Room {
  adults: number;
  children: number;
  childAges?: number[];
}

export interface DestinationConfig {
  cityCode: string;
  cityName: string;
  countryCode: string;
  nights: number;
}

export interface IntakeForm {
  destinations: DestinationConfig[];
  leavingFromCode: string;
  leavingFromName: string;
  nationality: string;     // ISO-2
  departureDate: string;   // YYYY-MM-DD
  rooms: Room[];
  starRating?: StarRating; // undefined = Any
  addTransfers: boolean;
  leadId?: string;         // trip started from a lead (/itinerary/new?lead=): saved against that lead
}

export interface Hotel {
  id: string;
  name: string;
  stars: StarRating;
  address: string;
  cityCode: string;
  thumb?: string;
  rating?: { score: number; label: string; reviewCount: number };
  refundable: boolean;
  mealPlan: string;          // 'Room Only' | 'Breakfast Included' | etc.
  pricePerNightPaise: number;
  room: { name: string; bedConfig: string };
  allImages?: string[];        // Full gallery (Hotelbeds Content API). thumb is allImages[0].
  rateKey?: string;            // the exact rate chosen, from the agent's one availability search
  roomOptions?: Array<{
    roomName: string; board: string; refundable: boolean; pricePerNightPaise: number; totalPaise: number; rateKey?: string;
    /** Fee schedule from the supplier; `from` is destination-local time. */
    cancellationPolicies?: Array<{ from: string; amountPaise: number }>;
    promotions?: Array<{ name?: string; remark?: string }>;
  }>;
  /** Live hotel listed without a price yet: show "Check price" (room search), never 0 or Select. */
  needsPriceCheck?: boolean;
  latitude?: number;           // supplier coordinates, when the supplier sent them
  longitude?: number;
  /** A few property facilities from the supplier (pool, wifi...), for the search card. */
  facilities?: string[];
}

export interface Stay {
  hotel: Hotel;
  checkIn: string;             // ISO datetime
  checkOut: string;
}

export interface Transfer {
  id: string;
  kind: 'arrival' | 'departure' | 'inter-city' | 'rental';
  fromName: string;            // e.g. 'Paris Orly Airport (ORY)'
  toName: string;              // e.g. 'Hotel (Central Paris)'
  vehicle: TransferVehicle;
  bagsAllowed: number;
  pricePaise: number;
  description?: string;
  /** Live Leamigo leg — everything needed to re-search, prebook and book it later. */
  leamigo?: LeamigoLeg;
  /** Live Leamigo hourly rental (kind 'rental'). */
  leamigoRental?: LeamigoRentalLeg;
  /** What the supplier says about this ride, shown when choosing it. */
  supplierInfo?: TransferSupplierInfo;
}

export interface TransferSupplierInfo {
  vehicleName?: string; models?: string[]; photo?: string;
  maxPassengers?: number; maxLuggage?: number; freeWaitMin?: number;
  kmsIncluded?: number; minimumHours?: number;
  features: string[];          // "Instant confirmation", "Meet & greet"…
  cancellation?: string;
  category?: string; distanceKm?: number; taxesPaise?: number; hourlyPaise?: number;
  extras?: Array<{ id: string; name: string; pricePaise: number | null }>;   // optional, not in the base price
  policies?: Array<{ title: string; description?: string }>;
}

export interface LeamigoRentalLeg {
  pickup: { address: string; latitude: number; longitude: number };
  pickupDate: string;
  pickupTime: string;
  hours: number;
  passengers: number;
  providerId: string;
  vehicleName: string;
}

export interface LeamigoLeg {
  from: { address: string; latitude: number; longitude: number };
  to: { address: string; latitude: number; longitude: number };
  pickupDate: string;          // YYYY-MM-DD
  pickupTime: string;          // HH:mm
  passengers: number;
  providerId: string;
  vehicleName: string;
  shared: boolean;
  luxury: boolean;
  /** Optional extras the agent added; their prices are included in the transfer's price. */
  extras?: Array<{ name: string; pricePaise: number }>;
}

export interface Activity {
  id: string;
  cityCode: string;
  name: string;
  durationMin: number;
  pricePaise: number;          // total for the trip's party
  /** "From, per person" figure (or per group when priceBasis is 'group'). */
  perPersonPaise?: number;
  priceBasis?: 'person' | 'group';
  thumb?: string;
  description?: string;        // supplier description (live inventory)
  category: 'sightseeing' | 'museum' | 'tour' | 'experience';
  /** Live Leamigo activity — the exact option/ticket priced for this party. */
  leamigo?: {
    activityId: number; optionId: number; ticketId: string; quantity: number; openDated: boolean;
    freeCancellation: boolean; cancellationRules: Array<{ hoursBefore: number; chargePct: number }>;
    /** Needs a start time (date_time_required). Picked in the builder; required to book. */
    timed?: boolean;
    startTime?: string;          // HH:mm
    /** Tickets to buy, when adults and children need different ones. */
    lines?: Array<{ ticketId: string; quantity: number; name?: string }>;
  };
  /** Listed by the supplier with nothing we can sell yet: visible in search, never bookable or added to a trip. */
  listOnly?: { activityId: number; checked: boolean };
  /** Every option on sale (search results only — not saved with the trip). */
  options?: ActivityOptionChoice[];
  supplierCategory?: string;
}

export interface ActivityOptionChoice {
  optionId: number; name: string; description?: string; ticketId: string; quantity: number;
  lines: Array<{ ticketId: string; quantity: number; name: string }>;
  pricePaise: number; perPersonPaise: number; priceBasis: 'person' | 'group';
  bookingType: 'date_required' | 'date_time_required' | 'open_dated';
  instantConfirmation: boolean; freeCancellation: boolean;
  confirmationType?: string; voucherType?: string; capacity?: number;
  cancellationRules: Array<{ hoursBefore: number; chargePct: number }>;
  tickets: Array<{ id: string; name: string; unitPaise: number; rangeFrom: number | null; rangeTo: number | null }>;
}

export type DayInclusion =
  | { kind: 'transfer'; transfer: Transfer }
  | { kind: 'own'; item: OwnItem }
  | { kind: 'note'; text: string };

/** Something the agency arranges itself. The price is the agency's cost; markup goes on top. Never charged to the wallet. */
export interface OwnItem { id: string; name: string; pricePaise: number }

export interface Day {
  dayNo: number;
  date: string;                // YYYY-MM-DD
  type: DayType;
  cityCode: string;
  cityName: string;
  fromCityCode?: string;       // for transit days
  fromCityName?: string;
  narrative: string;
  morning?: Activity;
  afternoon?: Activity;
  evening?: Activity;
  inclusions: DayInclusion[];
  overnightAtHotelId?: string;
  arrivalDetails?: { flightNumber: string; arrivalTime: string };
  departureDetails?: { flightNumber: string; departureTime: string };
}

export interface VisaItem {
  country: string;
  countryCode: string;
  description: string;
  included: boolean;
  pricePaise?: number;
}

export interface InsuranceItem {
  description: string;
  included: boolean;
  pricePaise: number;
}

export interface FlightLeg {
  /** Set on a return leg whose fare is already inside the outbound's (one return ticket). Its totalPaise is 0. */
  bundled?: boolean;
  segments: Array<{
    airlineCode: string;
    airlineName: string;
    flightNumber: string;
    fromIATA: string;
    toIATA: string;
    departureAt: string;
    arrivalAt: string;
  }>;
  totalPaise: number;
  cabin: CabinClass;
}

export interface FlightSelection extends FlightLeg {
  // Outbound is the base FlightLeg fields above.
  // Return is optional — populated when the agent searches & selects a
  // separate return leg for a round-trip itinerary.
  return?: FlightLeg;
}

export interface Itinerary {
  id: string;
  createdAt: string;
  intake: IntakeForm;
  destinations: Array<{
    cityCode: string;
    cityName: string;
    nights: number;
    stay?: Stay;
    /** The hotel an agent took off the trip, kept so it can be put back. */
    removedStay?: Stay;
  }>;
  days: Day[];
  flights?: FlightSelection;
  visa: VisaItem[];
  insurance: InsuranceItem;
  pricePaise: number;
  pricePerAdultPaise: number;
  currency: Currency;
  status: 'draft' | 'saved' | 'sent' | 'accepted' | 'booked';
  /** Notes for the agent from building the trip (e.g. live prices were slow). Not saved. */
  warnings?: string[];
  /** Every line carries the customer-level markup (a counsellor's view, lib/itinerary/sell-view); saving takes it off. */
  sellLevel?: boolean;
  /** Set when this trip is a saved proposal, so saving again updates it instead of creating another. */
  proposal?: { id: string; code: string; status: string; customerName?: string; customerEmail?: string; customerPhone?: string; markupPct: number };
}
