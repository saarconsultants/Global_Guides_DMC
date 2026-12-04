// Offline supplier contracts (Maldives resorts from a DMC): one document per contract PDF.
// Prices are NET, in the contract currency (USD), as printed. Dates are YYYY-MM-DD, both ends inclusive.
// Converted from the supplier's PDFs, checked by a person against the PDF, then made live in Admin.

import { z } from 'zod';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD');
const money = z.number().nonnegative();
const code = z.string().min(1).max(40);

/** Who may book it. ALL = any market. Region tags cover their countries (see markets.ts). */
export const MARKETS = ['ALL', 'IN', 'SOUTH_ASIA', 'ASIA', 'SEA', 'ME', 'GCC', 'TR', 'CN', 'RU_CIS', 'EU', 'OTHER'] as const;
export const MEAL_PLANS = ['RO', 'BB', 'HB', 'FB', 'AI', 'HB_PLUS', 'FB_PLUS', 'AI_PREMIUM'] as const;

const ageBand = z.object({ ageFrom: z.number().min(0).max(99), ageTo: z.number().min(0).max(99.99) });

export const contractSchema = z.object({
  resort: z.object({
    name: z.string().min(2),
    /** Atoll or island, as printed (e.g. "North Malé Atoll", "Maafushi"). */
    location: z.string().optional(),
    stars: z.number().int().min(1).max(5).optional(),
    /** Guesthouse/hotel on an inhabited island (lower green tax). */
    inhabitedIsland: z.boolean().default(false),
  }),
  supplier: z.string().min(2),
  /** File names this contract was read from. */
  sourceFiles: z.array(z.string()).min(1),
  title: z.string().optional(),                     // e.g. "India package 2026-27"
  markets: z.array(z.enum(MARKETS)).min(1),
  currency: z.literal('USD'),
  /** Book on or before `to` (and not before `from`). Omit a side when open. */
  bookingWindow: z.object({ from: date.optional(), to: date.optional() }).default({}),
  stayWindow: z.object({ from: date, to: date }),
  /** Minimum nights for the whole contract. Period-level minimums are on the period. */
  minNights: z.number().int().min(1).default(1),
  /** Dates on which check-out (or check-in) is not allowed. */
  noCheckOut: z.array(date).default([]),
  noCheckIn: z.array(date).default([]),
  /** Dates that can't be sold at all (no night of a stay may fall in them). */
  blackouts: z.array(z.object({ from: date, to: date })).default([]),
  /** Extra per room per night for short stays: applies when nights <= maxNights (smallest matching row wins). */
  shortStaySupplements: z.array(z.object({ maxNights: z.number().int().min(1), perRoomNight: money })).default([]),

  rooms: z.array(z.object({
    code,
    name: z.string().min(1),
    /** Guests the base price covers (usually 2; 4 for a 2-bedroom villa priced on quad). */
    baseOccupancy: z.number().int().min(1).max(12).default(2),
    /** Every allowed mix, from the "Max occupancy" column: "3A / 2A+2C" → [{3,0},{2,2}]. Infants (under 2) not counted unless the contract says so. */
    occupancy: z.array(z.object({ adults: z.number().int().min(1), children: z.number().int().min(0) })).min(1),
    note: z.string().optional(),
  })).min(1),

  /** Stay seasons. A season may have several date ranges (e.g. "01 Dec-23 Dec & 06 Jan-30 Apr"). */
  periods: z.array(z.object({
    code,
    ranges: z.array(z.object({ from: date, to: date })).min(1),
    minNights: z.number().int().min(1).optional(),
  })).min(1),

  /** Price per ROOM per NIGHT at baseOccupancy, for a room + season + meal plan. */
  rates: z.array(z.object({
    room: code, period: code, mealPlan: z.enum(MEAL_PLANS), price: money,
    /** Price for 1 adult alone, when the contract gives one. */
    single: money.optional(),
    /** A different price applies from this many nights (e.g. "1N stay" vs "Minimum 2N"). */
    minNights: z.number().int().min(1).optional(),
  })).default([]),

  /** Package pricing: `price` for exactly `nights` nights, plus `extraNight` per further night (0 = fixed length, no extension). Season = the check-in date's. */
  packageRates: z.array(z.object({
    room: code, period: code, mealPlan: z.enum(MEAL_PLANS), nights: z.number().int().min(1), price: money, extraNight: money,
  })).default([]),

  /** Per person per NIGHT beyond baseOccupancy. `rooms`/`periods` empty = applies to all. `nth` = which child (1-based), e.g. "3rd child". */
  extraGuests: z.array(ageBand.extend({
    type: z.enum(['adult', 'child', 'infant']),
    price: money,
    rooms: z.array(code).default([]),
    periods: z.array(code).default([]),
    nth: z.object({ from: z.number().int().min(1), to: z.number().int().min(1) }).optional(),
    /** True when this applies even within baseOccupancy (e.g. a child sharing a double). Default: only beyond baseOccupancy. */
    sharing: z.boolean().default(false),
    /** "NA" in the contract: not allowed. */
    notAllowed: z.boolean().default(false),
    /** Price only for these meal plans (when extra-guest prices differ by plan). Empty = all plans. */
    mealPlans: z.array(z.enum(MEAL_PLANS)).default([]),
  })).default([]),

  /** Upgrade from the booked meal plan, per person per NIGHT. */
  mealSupplements: z.array(z.object({
    from: z.enum(MEAL_PLANS), to: z.enum(MEAL_PLANS),
    adult: money, child: money.optional(), childAgeFrom: z.number().optional(), childAgeTo: z.number().optional(),
    periods: z.array(code).default([]),
  })).default([]),

  /** Return transfer per PERSON (airport ↔ resort). `included` = free. */
  transfers: z.array(z.object({
    name: z.string().min(1),                       // "Speedboat", "Seaplane", "Domestic flight + speedboat"
    included: z.boolean().default(false),
    adult: money.default(0), child: money.optional(), childAgeFrom: z.number().optional(), childAgeTo: z.number().optional(),
    infant: money.default(0),
    /** Prices are printed ONE WAY: the engine doubles them for the return trip. */
    oneWay: z.boolean().default(false),
    /** Must the guest take this (the only way to reach the resort)? */
    mandatory: z.boolean().default(false),
    /** Free for this many guests per room (e.g. package includes transfers for 2; "additional transfer per person" for the rest). */
    includedPerRoom: z.number().int().min(0).optional(),
    /** Only for these rooms (e.g. a 2-bedroom villa with transfers free for 4). Empty = all rooms. */
    rooms: z.array(code).default([]),
    /** Only for check-ins on or after / on or before these dates (a transfer price that changes mid-season). */
    checkInFrom: date.optional(), checkInTo: date.optional(),
  })).default([]),

  /** Compulsory gala dinners etc.: charged once per person when in-house that night. */
  festive: z.array(z.object({
    date, name: z.string(),
    adult: money, child: money.optional(), childAgeFrom: z.number().optional(), childAgeTo: z.number().optional(),
    /** Children free up to this many per room (e.g. "max 2 children FOC"). */
    freeChildren: z.number().int().optional(),
  })).default([]),

  /** Simple percentage offers we can apply. Anything else goes in `notes`. */
  offers: z.array(z.object({
    name: z.string(),
    pct: z.number().min(0).max(90),
    /** Booked at least this many days before check-in. */
    daysBefore: z.number().int().optional(),
    bookBy: date.optional(),
    stayFrom: date.optional(), stayTo: date.optional(),
    minNights: z.number().int().optional(),
    /** Applies to: room price only (default) or room + meals. */
    appliesTo: z.enum(['room', 'room_meals']).default('room'),
  })).default([]),

  taxes: z.object({
    /** As printed. Not stated = false: service charge, TGST and green tax are added. */
    included: z.boolean(),
    greenTaxIncluded: z.boolean().optional(),
    note: z.string().optional(),
  }),

  inclusions: z.array(z.string()).default([]),
  cancellation: z.string().optional(),
  payment: z.string().optional(),
  notes: z.array(z.string()).default([]),
  /** Anything the converter was unsure of, for the person checking it. */
  reviewFlags: z.array(z.string()).default([]),
}).superRefine((c, ctx) => {
  const rooms = new Set(c.rooms.map((r) => r.code)), periods = new Set(c.periods.map((p) => p.code));
  const check = (ok: boolean, msg: string) => { if (!ok) ctx.addIssue({ code: 'custom', message: msg }); };
  for (const r of [...c.rates, ...c.packageRates]) {
    check(rooms.has(r.room), `rate for unknown room ${r.room}`);
    check(periods.has(r.period), `rate for unknown period ${r.period}`);
  }
  for (const g of c.extraGuests) for (const x of g.rooms) check(rooms.has(x), `extra guest for unknown room ${x}`);
  for (const t of c.transfers) for (const x of t.rooms) check(rooms.has(x), `transfer for unknown room ${x}`);
  for (const p of c.periods) for (const r of p.ranges) check(r.from <= r.to, `period ${p.code} range ends before it starts`);
  check(c.stayWindow.from <= c.stayWindow.to, 'stay window ends before it starts');
  check(c.rates.length + c.packageRates.length > 0, 'no rates');
});

export type Contract = z.infer<typeof contractSchema>;
export type MealPlan = (typeof MEAL_PLANS)[number];
export type Market = (typeof MARKETS)[number];

export const MEAL_LABEL: Record<MealPlan, string> = {
  RO: 'Room Only', BB: 'Breakfast', HB: 'Half Board', FB: 'Full Board', AI: 'All Inclusive',
  HB_PLUS: 'Half Board Plus', FB_PLUS: 'Full Board Plus', AI_PREMIUM: 'Premium All Inclusive',
};
