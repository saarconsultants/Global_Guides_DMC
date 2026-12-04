// Confirm a proposal as a booking, including live supplier bookings (Hotelbeds, Unifystays, Leamigo).
// Server-only; called from /api/bookings/confirm (120s budget, see route).
//
// Order matters for money safety:
//   1. Atomically claim the proposal + debit the wallet + create a PENDING booking whose items are
//      saved as "pending" rows before any supplier is called. Two clicks can't both reach a supplier,
//      and an interrupted request leaves rows staff can settle (Admin › Bookings), not paid nothing.
//   2. Book each item with its supplier (never retried).
//   3. All failed → full rollback + refund. Otherwise each failed item is refunded to the wallet at
//      once and the booking is CONFIRMED (or PENDING while a supplier has not answered).
// A supplier on a test system books in TEST mode (no wallet charge, marked test) or is refused on
// production (see supplierBookingMode in lib/flags.ts).

import { errSummary } from '@/lib/observability';
import { db } from '@/lib/db/client';
import { emitNotification, tellCounsellorOwner } from '@/lib/db/notifications';
import { notifyPlatform, notifyStaff } from '@/lib/email/notify';
import { supplierBookingMode, TEST_BOOKING_LABEL, type Supplier } from '@/lib/flags';
import { formatInr } from '@/lib/format';
import { proposalToItinerary } from '@/lib/db/proposals';
import { isLive } from '@gg/hotelbeds';
import { sampleItems, combineModes } from '@/lib/bookings/sample';
import { verifyQuote, validateGuests, bookHotels, hotelbedsRow, INTERRUPTED, PRICE_TOLERANCE_PCT, type GuestsInput, type SupplierHotelBooking, type HotelQuote } from './hotelbeds';
import { leamigoLegs, validateContact, bookTransfers, leamigoRow, type TransferQuote, type SupplierTransferBooking, type LeadContact } from './leamigo';
import { isLive as leamigoLive } from '@gg/leamigo';
import { isLive as unifyLive } from '@gg/unifystays';
import { bookUnifyStays, missingGuestDetails, unifyRow, type SupplierUnifyBooking } from './unifystays';
import { changeSupplierItems, itemLabel } from './settle';
import { contractRow, contractRequestText, type SupplierContractBooking } from './contract';
import { validateItineraryPrices, walletDebitPaise } from '@/lib/itinerary/price';
import type { Itinerary } from '@/lib/itinerary/types';
import { todayIST } from '@/lib/format';

const NO_PRICE = 'This trip has no valid price. Open it in the builder, save it again, then book.';
export const NOTHING_TO_BOOK = 'This trip has no hotels, transfers or activities to book. Flights and visas are arranged by your agency.';

export type SupplierItem = SupplierHotelBooking | SupplierUnifyBooking | SupplierTransferBooking | SupplierContractBooking;

export type ConfirmResult =
  | { ok: true; bookingId: string; code: string; status: 'CONFIRMED' | 'PENDING'; hotels: SupplierItem[]; isTest: boolean; paidPaise: number; refundedPaise: number }
  | { ok: false; error: string; code?: 'not_found' | 'already_booked' | 'bad_status' | 'insufficient_funds' | 'quote' | 'guests' | 'price_change' | 'supplier_failed'; hotels?: SupplierItem[] };

/**
 * Puts the suppliers' answers (same order as the saved rows) over the rows still waiting on this booking
 * call, in place. A row staff settled meanwhile in Admin › Bookings keeps their outcome; a different
 * answer for it comes back as a conflict for Global Guides.
 */
export function mergeSupplierResults(items: SupplierItem[], results: SupplierItem[]): { replaced: SupplierItem[]; conflicts: Array<{ was: SupplierItem; now: SupplierItem }> } {
  const replaced: SupplierItem[] = [], conflicts: Array<{ was: SupplierItem; now: SupplierItem }> = [];
  results.forEach((res, i) => {
    const cur = items[i];
    if (cur?.status === 'PENDING' && cur.error === INTERRUPTED) { items[i] = res; replaced.push(res); }
    else if (cur && cur.status !== res.status) conflicts.push({ was: cur, now: res });
  });
  return { replaced, conflicts };
}

/** What the wallet is charged for one live item: the supplier's price at booking, above or below the quote (see walletDebitPaise). */
export const chargedFor = (q: { netPaise: number; quotedPaise: number }) => q.netPaise;

/** Trip lines the platform does not book or charge (the agency arranges them), in words. */
export function notChargedLines(it: Pick<Itinerary, 'flights' | 'visa'> & Partial<Pick<Itinerary, 'days'>>): string[] {
  const out: string[] = [];
  const leg = (l: NonNullable<Itinerary['flights']>, what: string) => {
    const s = l.segments ?? [];
    return s.length ? `${what} ${s[0]!.fromIATA} → ${s[s.length - 1]!.toIATA}` : what;
  };
  if (it.flights) {
    out.push(leg(it.flights, 'Flight'));
    if (it.flights.return) out.push(leg(it.flights.return, 'Return flight'));
  }
  for (const d of it.days ?? []) for (const i of d.inclusions ?? []) if (i.kind === 'own') out.push(i.item.name);
  for (const v of it.visa ?? []) if (v.included) out.push(`Visa for ${v.country}`);
  return out;
}

/** Which suppliers a trip books through, and how each may book now. Shared with /api/bookings/prepare. */
export function bookingMode(suppliers: Supplier[]): { mode: 'LIVE' | 'TEST' } | { error: string } {
  // One rule set (and its self-check) lives in sample.ts combineModes.
  const m = combineModes([...new Set(suppliers)].map((s) => supplierBookingMode(s)));
  return m.mode === 'BLOCKED' ? { error: m.reason } : m;
}

/** Names only (title, first, last) for the booking record; passport details go to the supplier and are not kept. */
const namesOnly = (g?: GuestsInput) => g?.rooms?.length
  ? JSON.stringify({ rooms: g.rooms.map((r) => ({ adults: (r.adults ?? []).map(pick), children: (r.children ?? []).map(pick) })) })
  : null;
const pick = (p: { title?: string; name?: string; surname?: string }) => ({ title: String(p.title ?? '').slice(0, 10), name: String(p.name ?? '').slice(0, 60), surname: String(p.surname ?? '').slice(0, 60) });

export async function confirmProposalBooking(args: {
  agencyId: string; userId: string; proposalId: string;
  quoteToken?: string; guests?: GuestsInput; contact?: LeadContact; acceptPriceChange?: boolean;
  /** The agent's public IP: some Unifystays suppliers require it. */
  endUserIp?: string;
  /** Epoch ms by which supplier waiting must stop, so the request ends inside its time limit. */
  deadline?: number;
}): Promise<ConfirmResult> {
  const { agencyId, userId, proposalId } = args;
  const proposal = await db.proposal.findFirst({ where: { id: proposalId, agencyId }, include: { lead: true } });
  if (!proposal) return { ok: false, code: 'not_found', error: 'Proposal not found.' };
  if (proposal.status === 'BOOKED') return { ok: false, code: 'already_booked', error: 'Already booked.' };
  if (proposal.status === 'SUPERSEDED' || proposal.status === 'DECLINED') return { ok: false, code: 'bad_status', error: 'This proposal cannot be booked in its current state.' };
  // A fully cancelled booking does not block booking the trip again.
  if (await db.booking.findFirst({ where: { proposalId, agencyId, status: { not: 'CANCELLED' } } })) return { ok: false, code: 'already_booked', error: 'Already booked.' };

  const it = proposalToItinerary(proposal as any);
  if (!it) return { ok: false, code: 'bad_status', error: 'Proposal data is unreadable.' };
  if (it.intake.departureDate.slice(0, 10) < todayIST()) return { ok: false, code: 'bad_status', error: 'This trip’s travel date has passed. Revise the proposal with new dates to book it.' };

  // Never take payment on a made-up price, however this was reached.
  const samples = sampleItems(it);
  if (samples.length) return { ok: false, code: 'bad_status', error: `Can't book sample prices: ${samples.map((x) => x.hotelName).join(', ')}.` };
  try { validateItineraryPrices(it); } catch { return { ok: false, code: 'bad_status', error: NO_PRICE }; }

  // Which items go through which supplier?
  const hbStays = isLive('hotels') ? it.destinations.filter((d) => d.stay?.hotel.id.startsWith('HB-')) : [];
  const usStays = unifyLive() ? it.destinations.filter((d) => d.stay?.hotel.id.startsWith('US-')) : [];
  // Offline contracts are booked on request (lib/bookings/contract.ts): always live, no supplier system.
  const crStays = it.destinations.filter((d) => d.stay?.hotel.id.startsWith('CR-'));
  const liveStays = [...hbStays, ...usStays, ...crStays];
  const liveLegs = leamigoLive() ? leamigoLegs(it) : [];
  const liveCount = liveStays.length + liveLegs.length;
  // Everything else on a trip is blocked by sampleItems, so nothing live means only flights or visas.
  if (!liveCount) return { ok: false, code: 'bad_status', error: NOTHING_TO_BOOK };

  const mode = bookingMode([...(hbStays.length ? ['HOTELBEDS' as const] : []), ...(usStays.length ? ['UNIFYSTAYS' as const] : []), ...(liveLegs.length ? ['LEAMIGO' as const] : [])]);
  if ('error' in mode) return { ok: false, code: 'bad_status', error: mode.error };
  const isTest = mode.mode === 'TEST';

  const v = verifyQuote(args.quoteToken ?? '', proposalId);
  if (!v.ok) return { ok: false, code: 'quote', error: v.error };
  const quoteHotels: HotelQuote[] = v.hotels, quoteTransfers: TransferQuote[] = v.transfers;
  if (quoteHotels.length !== liveStays.length || quoteTransfers.length !== liveLegs.length) return { ok: false, code: 'quote', error: 'Not every hotel and transfer passed the live price check. Resolve the listed problems first.' };
  if (liveStays.length) {
    const bad = validateGuests(args.guests as GuestsInput, it.intake.rooms);
    if (bad) return { ok: false, code: 'guests', error: bad };
  }
  if (liveLegs.length || usStays.length) {
    const bad = validateContact(args.contact);
    if (bad) return { ok: false, code: 'guests', error: bad };
  }
  if (usStays.length) {
    const missing = missingGuestDetails(quoteHotels, args.guests as GuestsInput, args.contact!);
    if (missing) return { ok: false, code: 'guests', error: missing };
  }
  const rises = [...quoteHotels.map((h) => ({ n: h.hotelName, p: h.priceChangePct })), ...quoteTransfers.map((t) => ({ n: `${t.fromName} → ${t.toName}`, p: t.priceChangePct }))].filter((x) => x.p > PRICE_TOLERANCE_PCT);
  if (rises.length && !args.acceptPriceChange) return { ok: false, code: 'price_change', error: `Supplier price went up for ${rises.map((x) => x.n).join(', ')}. Accept the new price to continue.` };

  // Wallet debit, worked out on the server from the saved trip (never a browser total): see walletDebitPaise.
  // A test booking charges nothing, so it skips the "no valid price" check below (FOUNDATION.md "Test bookings").
  let debit = 0n;
  // How far live supplier prices moved the cost from what the proposal recorded (+ rise, - fall).
  let costChange = 0n;
  if (!isTest) {
    const visaFee = (await db.agency.findUnique({ where: { id: agencyId }, select: { visaFeePaise: true } }))?.visaFeePaise ?? 0n;
    const quotes = [...quoteHotels, ...quoteTransfers];
    debit = walletDebitPaise({ it, storedNetPaise: proposal.netCostPaise, visaFeePaise: visaFee, quotes });
    if (debit <= 0n) return { ok: false, code: 'bad_status', error: NO_PRICE };
    // Sum of each item's change, so a full cancellation can undo exactly this (settle.ts releaseTrip).
    costChange = BigInt(quotes.reduce((s, q) => s + chargedFor(q) - q.quotedPaise, 0));
  }
  const priorStatus = proposal.status;

  // Rows saved before any supplier call, in the same order as the results below.
  const hbQuotes = quoteHotels.filter((h) => !h.supplier);
  const usQuotes = quoteHotels.filter((h) => h.supplier === 'UNIFYSTAYS');
  const crQuotes = quoteHotels.filter((h) => h.supplier === 'CONTRACT');
  const quotesInOrder = [...hbQuotes, ...usQuotes, ...quoteTransfers, ...crQuotes];
  // What each item was charged, and the proposal's price for it (test bookings charge nothing).
  const priced = (q: { netPaise: number; quotedPaise: number }) => (isTest ? { chargedPaise: 0 } : { chargedPaise: chargedFor(q), quotedPaise: q.quotedPaise });
  const placeholders: SupplierItem[] = [
    ...hbQuotes.map((q) => ({ ...hotelbedsRow(q), ...priced(q), status: 'PENDING' as const, error: INTERRUPTED })),
    ...usQuotes.map((q) => ({ ...unifyRow(q, args.guests!, proposal.code), ...priced(q), status: 'PENDING' as const, error: INTERRUPTED })),
    ...quoteTransfers.map((q) => ({ ...leamigoRow(q, proposal.code), ...priced(q), status: 'PENDING' as const, error: INTERRUPTED })),
    // Already in its final waiting state: staff settle it once the resort answers.
    ...crQuotes.map((q) => ({ ...contractRow(q, args.guests!), ...priced(q) })),
  ];

  let bookingId: string;
  try {
    bookingId = (await db.$transaction(async (tx) => {
      const claimed = await tx.proposal.updateMany({
        where: { id: proposalId, agencyId, status: { notIn: ['BOOKED', 'SUPERSEDED', 'DECLINED'] } },
        data: { status: 'BOOKED' },
      });
      if (claimed.count === 0) throw new Error('ALREADY_BOOKED');
      if (debit > 0n) {
        // The wallet may go below zero, down to the agency's credit limit.
        const limit = (await tx.agency.findUnique({ where: { id: agencyId }, select: { creditLimitPaise: true } }))?.creditLimitPaise ?? 0n;
        const debited = await tx.agency.updateMany({ where: { id: agencyId, walletPaise: { gte: debit - limit } }, data: { walletPaise: { decrement: debit } } });
        if (debited.count === 0) throw new Error('INSUFFICIENT_FUNDS');
      }
      const b = await tx.booking.create({
        data: {
          agencyId, proposalId, paidPaise: debit, status: 'PENDING', isTest, bookedById: userId,
          supplierJson: JSON.stringify(placeholders), guestsJson: namesOnly(args.guests),
          contactJson: args.contact ? JSON.stringify(args.contact) : null,
        },
      });
      if (debit > 0n) await tx.walletTxn.create({ data: { agencyId, type: 'DEBIT', amountPaise: debit, ref: proposal.code, note: `Booking · ${proposal.name}`, createdById: userId, bookingId: b.id } });
      // The customer price stays; the agency's cost and margin follow what the suppliers really charged.
      if (costChange !== 0n) {
        await tx.proposal.update({ where: { id: proposalId }, data: { netCostPaise: { increment: costChange }, markupPaise: { decrement: costChange } } });
        if (proposal.leadId) await tx.leadNote.create({ data: { leadId: proposal.leadId, authorId: userId, kind: 'SYSTEM', body: `Supplier prices ${costChange > 0n ? 'rose' : 'fell'} by ${formatInr(costChange > 0n ? costChange : -costChange)} at booking ${proposal.code}. The customer price is unchanged; the cost and margin were updated.` } });
      }
      return b;
    })).id;
  } catch (e: any) {
    if (e?.message === 'ALREADY_BOOKED') return { ok: false, code: 'already_booked', error: 'Already booked.' };
    if (e?.message === 'INSUFFICIENT_FUNDS') return { ok: false, code: 'insufficient_funds', error: 'Not enough wallet balance or credit for this booking. Recharge the wallet and try again.' };
    throw e;
  }
  if (proposal.leadId) await db.lead.update({ where: { id: proposal.leadId }, data: { status: 'BOOKED' } }).catch(() => undefined);

  let results: SupplierItem[];
  try {
    const [hotelResults, unifyResults, transferResults] = await Promise.all([
      hbQuotes.length ? bookHotels({ hotels: hbQuotes, guests: args.guests!, rooms: it.intake.rooms, clientReference: proposal.code }) : Promise.resolve([] as SupplierHotelBooking[]),
      usQuotes.length ? bookUnifyStays({ hotels: usQuotes, guests: args.guests!, contact: args.contact!, rooms: it.intake.rooms, clientReference: proposal.code, endUserIp: args.endUserIp, deadline: args.deadline }) : Promise.resolve([] as SupplierUnifyBooking[]),
      liveLegs.length ? bookTransfers({ transfers: quoteTransfers, contact: args.contact!, clientReference: proposal.code, guestNames: (args.guests?.rooms ?? []).flatMap((r) => [...r.adults, ...r.children]).map((p) => `${p.name} ${p.surname}`.trim()) }) : Promise.resolve([] as SupplierTransferBooking[]),
    ]);
    results = [...hotelResults, ...unifyResults, ...transferResults, ...crQuotes.map((q) => contractRow(q, args.guests!))];
  } catch (e: any) {
    // Something broke mid-way: the booking and its pending rows stay for staff to settle. Never retry blindly.
    console.error('[confirm] supplier step failed', errSummary(e));
    await notifyPlatform(`Booking interrupted · ${proposal.code}`, `Booking ${proposal.code} (${proposal.name}) for agency ${agencyId} stopped while the suppliers were being called: ${errSummary(e)}.\nIts items are pending. Check each with the supplier and settle them in Admin › Bookings.`);
    return { ok: true, bookingId, code: proposal.code, status: 'PENDING', hotels: placeholders, isTest, paidPaise: Number(debit), refundedPaise: 0 };
  }
  results.forEach((r, i) => Object.assign(r, priced(quotesInOrder[i]!)));
  if (crQuotes.length) {
    await notifyPlatform(`Resort request · ${proposal.code}`, contractRequestText(proposal.code, bookingId, results.filter((r): r is SupplierContractBooking => r.supplier === 'CONTRACT'), it.intake.rooms));
  }

  // Every live booking failed → nothing is held at any supplier: undo everything.
  // A pending one (no answer yet) may yet go through, so it never triggers this.
  // Only while nobody has touched the booking: staff may have settled an item in Admin › Bookings during
  // the supplier wait (and refunded it). Then the guarded save below records the failures instead.
  if (results.every((h) => h.status === 'FAILED')) {
    const undone = await db.$transaction(async (tx) => {
      const del = await tx.booking.deleteMany({ where: { id: bookingId, supplierJson: JSON.stringify(placeholders), refundedPaise: 0n } });
      if (del.count === 0) return false;
      if (debit > 0n) {
        await tx.agency.update({ where: { id: agencyId }, data: { walletPaise: { increment: debit } } });
        await tx.walletTxn.create({ data: { agencyId, type: 'REFUND', amountPaise: debit, ref: proposal.code, note: 'Supplier booking failed · debit reversed', createdById: userId } });
      }
      await tx.proposal.update({ where: { id: proposalId }, data: { status: priorStatus, ...(costChange !== 0n ? { netCostPaise: { decrement: costChange }, markupPaise: { increment: costChange } } : {}) } });
      if (proposal.leadId) await tx.lead.updateMany({ where: { id: proposal.leadId, status: 'BOOKED' }, data: { status: proposal.lead?.status ?? 'ACCEPTED' } });
      return true;
    });
    if (undone) {
      await notifyPlatform(`Booking failed · ${proposal.code}`, alertText(proposal.code, agencyId, bookingId, isTest, results));
      return { ok: false, code: 'supplier_failed', error: results.map((h) => `${itemLabel(h)}: ${h.error}`).join(' · '), hotels: results };
    }
  }

  // Save the outcome; each failed item's charge goes straight back to the wallet. A result only replaces
  // a row still waiting on this call: a row staff already settled keeps their outcome (and refund), and
  // a disagreement goes to Global Guides to sort out with the supplier.
  let saved: Awaited<ReturnType<typeof changeSupplierItems>>;
  const conflicts: Array<{ was: SupplierItem; now: SupplierItem }> = [];
  try {
    saved = await changeSupplierItems(bookingId, agencyId, (items) => {
      const m = mergeSupplierResults(items, results);
      conflicts.splice(0, conflicts.length, ...m.conflicts);
      return { refunds: m.replaced.filter((h) => h.status === 'FAILED').map((h) => ({ item: h, amountPaise: h.chargedPaise ?? h.netPaise, note: `Not booked · ${itemLabel(h)}` })) };
    }, { userId });
  } catch (e) {
    // Booked at the supplier but not saved here: the references exist only in this alert.
    await notifyPlatform(`Booking not saved · ${proposal.code}`, `${alertText(proposal.code, agencyId, bookingId, isTest, results)}\n\nSaving the result failed: ${errSummary(e)}`);
    throw e;
  }
  for (const c of conflicts) {
    await notifyPlatform(`Booking conflict · ${proposal.code}`, `${c.now.supplier} ${itemLabel(c.now)} on booking ${bookingId} (agency ${agencyId}) was already settled as ${c.was.status} in Admin › Bookings, but the supplier then answered ${c.now.status}${c.now.reference ? ` (ref ${c.now.reference})` : ''}. The settled outcome was kept.${c.now.status === 'CONFIRMED' ? ' The item is booked at the supplier and was refunded: cancel it there, or re-debit the agency.' : ''}`);
  }
  const items = saved?.items ?? results;
  const refunded = saved?.refundedPaise ?? 0;

  await announce({ agencyId, userId, proposal, it, items, isTest, debit, refunded });
  // Every item ended not booked (some settled by staff during the wait): nothing is held.
  if (saved?.status === 'CANCELLED') return { ok: false, code: 'supplier_failed', error: items.map((h) => `${itemLabel(h)}: ${h.error ?? h.status}`).join(' · '), hotels: items };
  const status = saved?.status === 'PENDING' ? 'PENDING' : 'CONFIRMED';
  return { ok: true, bookingId, code: proposal.code, status, hotels: items, isTest, paidPaise: Number(debit), refundedPaise: refunded };
}

/** Bell + email to the agent who booked, and an alert to Global Guides when anything needs a person. */
async function announce(a: {
  agencyId: string; userId: string; proposal: { code: string; name: string; ownerUserId: string | null; lead: { customerName: string } | null };
  it: Itinerary; items: SupplierItem[]; isTest: boolean; debit: bigint; refunded: number;
}) {
  const { agencyId, userId, proposal, items } = a;
  const failed = items.filter((h) => h.status === 'FAILED');
  const pending = items.filter((h) => h.status === 'PENDING');
  const confirmed = items.filter((h) => h.status === 'CONFIRMED');
  const test = a.isTest ? `${TEST_BOOKING_LABEL}. ` : '';
  const customer = proposal.lead?.customerName ?? 'Customer';
  const offline = notChargedLines(a.it);
  const flights = offline.filter((l) => /flight/i.test(l));

  if (failed.length) {
    await emitNotification({
      agencyId, userId, kind: 'BOOKING_FAILED', href: '/bookings',
      title: `Part of ${proposal.code} could not be booked`,
      body: `${test}${failed.map(itemLabel).join(', ')} could not be booked.${a.refunded > 0 ? ` ${formatInr(a.refunded)} has been returned to your wallet.` : ''}${confirmed.length ? ` Booked: ${confirmed.map(itemLabel).join(', ')}.` : ''}`,
    });
    await notifyStaff({ agencyId, userId, template: 'booking_failed', data: { code: proposal.code, tripName: proposal.name, items: failed.map(itemLabel), refundedPaise: a.refunded, href: '/bookings' } });
    if (proposal.ownerUserId !== userId) await tellCounsellorOwner({ agencyId, ownerUserId: proposal.ownerUserId, kind: 'BOOKING_FAILED', title: `Part of ${proposal.code} could not be booked`, body: `${test}${failed.map(itemLabel).join(', ')} could not be booked.${confirmed.length ? ` Booked: ${confirmed.map(itemLabel).join(', ')}.` : ''}` });
  } else if (!pending.length) {
    await emitNotification({
      agencyId, userId, kind: 'BOOKING_CONFIRMED', href: '/bookings',
      title: `${a.isTest ? 'Test booking' : 'Booking'} confirmed · ${proposal.code}`,
      body: `${test}${customer} · ${proposal.name} · ${confirmed.map((h) => h.reference).filter(Boolean).join(', ')}${offline.length ? ` · Arranged by your agency, not charged: ${offline.join(', ')}` : ''}`,
    });
    await notifyStaff({ agencyId, userId, template: 'booking_confirmed', data: { code: proposal.code, tripName: proposal.name, customerName: proposal.lead?.customerName, paidPaise: a.debit, test: a.isTest, href: '/bookings' } });
    if (proposal.ownerUserId !== userId) await tellCounsellorOwner({ agencyId, ownerUserId: proposal.ownerUserId, kind: 'BOOKING_CONFIRMED', title: `${a.isTest ? 'Test booking' : 'Booking'} confirmed · ${proposal.code}`, body: `${test}${proposal.code} is booked by your agency. ${customer} · ${proposal.name}` });
  }
  if (pending.length) {
    await emitNotification({
      agencyId, userId, kind: 'BOOKING_CONFIRMED', href: '/bookings',
      title: `Booking waiting for a supplier · ${proposal.code}`,
      body: `${test}${pending.map(itemLabel).join(', ')} is waiting for the supplier to confirm. Do not book it again: check it in Bookings.`,
    });
  }

  // Global Guides: anything a person must look at.
  const lines = [
    ...failed.map((h) => `NOT BOOKED (refunded): ${itemLabel(h)} · ${h.error ?? ''}`),
    ...pending.map((h) => `PENDING: ${h.supplier} ${itemLabel(h)}${h.reference ? ` · ref ${h.reference}` : ''} · ${h.error ?? 'waiting for the supplier'}`),
    // Flights are ticketed by the agency (DECISIONS.md): Global Guides is told; visa notes are information only.
    ...(flights.length ? [`To be ticketed by the agency (not charged): ${flights.join(', ')}`] : []),
  ];
  if (lines.length) {
    await notifyPlatform(
      `${a.isTest ? '[TEST] ' : ''}Booking ${failed.length || pending.length ? 'needs attention' : 'with flights to ticket'} · ${proposal.code}`,
      [`Booking ${proposal.code} · ${proposal.name} · agency ${agencyId}`, `Charged: ${formatInr(a.debit)}${a.refunded ? ` · refunded ${formatInr(a.refunded)}` : ''}`, '', ...lines, '', 'Pending items can be settled in Admin › Bookings.'].join('\n'),
    );
  }
}

/** Platform alert body: codes, statuses and supplier references only, never guest names or contacts. */
function alertText(code: string, agencyId: string, bookingId: string, isTest: boolean, items: SupplierItem[]): string {
  return [
    `Proposal ${code} · booking ${bookingId} · agency ${agencyId}${isTest ? ' · TEST booking (no wallet charge)' : ''}`,
    ...items.map((h) => `${h.supplier} · ${itemLabel(h)} · ${h.status}${h.reference ? ` · ref ${h.reference}` : ''}${h.supplier === 'LEAMIGO' && h.agentRef ? ` · our ref ${h.agentRef}` : ''}${h.supplier === 'UNIFYSTAYS' && !h.reference ? ` · idempotency key ${h.idempotencyKey}` : ''}${h.error ? ` · ${h.error}` : ''}`),
  ].join('\n');
}
