// CRUD helpers for proposals + leads. Multi-tenant aware via requireAgency().

import { randomBytes, randomInt } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { db } from './client';
import { requireAgency } from '@/lib/auth/ctx';
import { can, requirePermission, proposalScope, leadScope } from '@/lib/auth/permissions';
import { itineraryPriceBreakdown, validateItineraryPrices } from '@/lib/itinerary/price';
import { computeTax, taxIsOn, type TaxSettings } from '@/lib/tax';
import { getDisplayRate } from '@/lib/fx-display';
import { findCity, findCityCodeByName, searchCities } from '@/lib/cities';
import { computeAndRecordCommissions } from './commissions';
import { parseMarkupRules, parseProductMarkup, resolveTripMarkup } from '@/lib/markup';
import { flightsEnabled } from '@/lib/flags';
import { scaleItinerary } from '@/lib/itinerary/sell-view';
import { agencySellPcts } from '@/lib/search/sell-markups';
import type { Itinerary } from '@/lib/itinerary/types';

const PROPOSAL_PREFIX = 'GG';
const DAY_MS = 86_400_000;

/** GG- plus 7 random digits (9 million codes shared by every agency). Unique, so creates go through createProposalWithCode. */
export function genCode() {
  return `${PROPOSAL_PREFIX}-${randomInt(1_000_000, 10_000_000)}`;
}

export function genShareToken() {
  return randomBytes(18).toString('base64url');
}

const isCodeClash = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002' && String((e.meta as any)?.target ?? '').includes('code');

/**
 * Creates a proposal with a fresh code, retrying on the rare clash with an existing code.
 * Pass `tx` to create inside a transaction; a clash aborts a Postgres transaction, so retry
 * around the whole transaction instead (see saveProposal).
 */
export async function createProposalWithCode(data: Omit<Prisma.ProposalUncheckedCreateInput, 'code'>, tx: Prisma.TransactionClient = db) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await tx.proposal.create({ data: { ...data, code: genCode() } });
    } catch (e) {
      if (tx !== db || !isCodeClash(e) || attempt >= 5) throw e;
    }
  }
}

/** Runs `fn` again (up to 5 times) when it failed on a proposal-code clash. */
async function retryOnCodeClash<T>(fn: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try { return await fn(); } catch (e) { if (!isCodeClash(e) || attempt >= 5) throw e; }
  }
}

/** Tax applies only when the agency has a GSTIN and a non-zero rate (DECISIONS: taxes). */
export function agencyTaxSettings(a: { gstin?: string | null; gstPct?: number | null; gstBasis?: string | null; tcsPct?: number | null }): TaxSettings | null {
  const s: TaxSettings = { gstPct: a.gstPct ?? 0, gstBasis: a.gstBasis ?? 'TOTAL', tcsPct: a.tcsPct ?? 0 };
  return a.gstin?.trim() && taxIsOn(s) ? s : null;
}

/** Any destination outside India (TCS on overseas packages). An unknown country counts as overseas. */
export function isOverseasTrip(it: Pick<Itinerary, 'destinations' | 'intake'>): boolean {
  const country = (code: string) => it.intake?.destinations?.find((d) => d.cityCode === code)?.countryCode || findCity(code)?.countryCode || '';
  return it.destinations.some((d) => country(d.cityCode) !== 'IN');
}

/** When a quote saved now stops being valid. */
export function quoteValidUntil(days: number | null | undefined, from = new Date()): Date {
  return new Date(from.getTime() + Math.max(1, days ?? 7) * DAY_MS);
}

/** Expiry of a saved proposal: its stored validUntil, else (older rows) createdAt + the agency's validity. */
export function proposalValidUntil(p: { validUntil: Date | null; createdAt: Date }, quoteValidityDays: number | null | undefined): Date {
  return p.validUntil ?? quoteValidUntil(quoteValidityDays, p.createdAt);
}

export interface SaveProposalArgs {
  itinerary: Itinerary;
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string;
  markupPct?: number;        // override of agency default
}

/**
 * Net (added up here from the trip's lines, never the browser's total), the agent's markup on top,
 * and the customer total. Markup precedence lives in lib/markup.ts resolveTripMarkup. Throws
 * ItineraryPriceError (friendly message) on a negative, fractional or non-numeric line price.
 */
export async function priceProposal(agencyId: string, it: Itinerary, override?: number) {
  validateItineraryPrices(it);
  const agency = await db.agency.findUnique({ where: { id: agencyId }, select: { markupPct: true, markupConfigJson: true, markupRulesJson: true, visaFeePaise: true, gstin: true, gstPct: true, gstBasis: true, tcsPct: true, quoteValidityDays: true, currency: true } });
  const lines = itineraryPriceBreakdown(it, { visaFeePaise: agency?.visaFeePaise ?? 0n });
  const net = BigInt(lines.total);
  if (lines.total !== it.pricePaise) console.warn('[priceProposal] browser total differs from the server total', it.id, it.pricePaise, String(net));
  const m = resolveTripMarkup(
    { defaultPct: agency?.markupPct ?? 15, productPct: parseProductMarkup(agency?.markupConfigJson), rules: parseMarkupRules(agency?.markupRulesJson) },
    { lines, destinationCodes: it.destinations.map((d) => d.cityCode), travelDate: it.intake.departureDate, overridePct: override },
  );
  const sell = net + m.markupPaise;
  // GST/TCS from the agency's own settings, added on top and stored (pricePaise includes them).
  const taxSettings = agency ? agencyTaxSettings(agency) : null;
  const tax = taxSettings ? computeTax(taxSettings, { sellPaise: Number(sell), netPaise: Number(net), overseas: isOverseasTrip(it) }) : null;
  const gst = BigInt(tax?.gstPaise ?? 0), tcs = BigInt(tax?.tcsPaise ?? 0);
  const total = sell + gst + tcs;
  const adults = it.intake.rooms.reduce((s, r) => s + r.adults, 0) || 1;
  // The quote keeps the currency and exchange rate of the day it was priced.
  const currency = (agency?.currency ?? 'INR').toUpperCase();
  // 1 for INR marks the row as locked too (null = a row saved before quotes kept their rate).
  const fxRate = currency === 'INR' ? 1 : await getDisplayRate(currency);
  return {
    net, markup: sell - net, total, perAdult: BigInt(Math.round(Number(total) / adults)),
    record: {
      netCostPaise: net, markupPaise: sell - net, pricePaise: total, pricePerAdultPaise: BigInt(Math.round(Number(total) / adults)),
      gstPaise: gst, tcsPaise: tcs,
      taxJson: taxSettings ? JSON.stringify({ ...taxSettings, gstBasePaise: tax!.gstBasePaise }) : null,
      currency, fxRate,
      validUntil: quoteValidUntil(agency?.quoteValidityDays),
    },
  };
}

// Travel insurance is never sold and flights can't be on a trip while Flights is off (DECISIONS.md).
// A counsellor's builder holds customer-level prices (lib/itinerary/sell-view, marked sellLevel): they go
// back to net here, so the trip is stored and priced exactly as an owner's would be.
async function tripForSave(agencyId: string, raw: Itinerary): Promise<Itinerary> {
  const it = raw.sellLevel === true ? scaleItinerary(raw, await agencySellPcts(agencyId), 'down') : raw;
  return { ...it, flights: flightsEnabled() ? it.flights : undefined, insurance: { description: it.insurance?.description ?? '', included: false, pricePaise: 0 } };
}

const contentOf = (it: Itinerary) => ({
  name: tripName(it),
  travelDate: new Date(it.intake.departureDate),
  nationality: it.intake.nationality,
  // Trip inputs the builder needs when the proposal is reopened (departure city, star filter, transfers).
  travelers: JSON.stringify({
    rooms: it.intake.rooms, leavingFromCode: it.intake.leavingFromCode, leavingFromName: it.intake.leavingFromName,
    starRating: it.intake.starRating, addTransfers: it.intake.addTransfers,
  }),
  destinations: JSON.stringify(it.destinations),
  days: JSON.stringify(it.days),
  flights: it.flights ? JSON.stringify(it.flights) : null,
  visa: JSON.stringify(it.visa),
  insurance: JSON.stringify(it.insurance),
});

/**
 * Did a save change what the customer sees in an accepted quote? Contact-only edits (or a re-save with
 * nothing changed) keep the acceptance. Rooms are compared, not the whole travelers JSON, so the extra
 * intake fields stored since do not count as a change on older rows.
 */
export function tripChanged(
  p: Pick<Prisma.ProposalGetPayload<object>, 'pricePaise' | 'travelers' | 'destinations' | 'days' | 'flights' | 'visa' | 'insurance' | 'nationality' | 'travelDate'>,
  next: ReturnType<typeof contentOf>, total: bigint,
): boolean {
  let rooms = '';
  try { rooms = JSON.stringify(JSON.parse(p.travelers).rooms); } catch { /* unreadable: counts as changed */ }
  return total !== p.pricePaise
    || rooms !== JSON.stringify(JSON.parse(next.travelers).rooms)
    || next.destinations !== p.destinations || next.days !== p.days || next.flights !== p.flights
    || next.visa !== p.visa || next.insurance !== p.insurance || next.nationality !== p.nationality
    || next.travelDate.toISOString().slice(0, 10) !== p.travelDate.toISOString().slice(0, 10);
}

/**
 * Save edits to an existing proposal in place: same code, same customer link, same lead.
 * An accepted proposal goes back to SENT only when the trip or price the customer accepted changed.
 */
export async function updateProposal(args: SaveProposalArgs & { proposalId: string }): Promise<{ id: string; code: string; shareToken: string; status: string }> {
  const actor = await requirePermission('trip.build');
  const it = await tripForSave(actor.agencyId, args.itinerary);
  const p = await db.proposal.findFirst({ where: { id: args.proposalId, agencyId: actor.agencyId, ...proposalScope(actor) } });
  if (!p) throw new Error('Proposal not found.');
  if (p.status === 'BOOKED') throw new Error('This trip is already booked, so it can\u2019t be changed here. Use Copy on the Proposals page to quote a new one.');
  if (p.status === 'SUPERSEDED' || p.status === 'DECLINED') throw new Error('This proposal is closed. Use Copy on the Proposals page to start a new one from it.');
  // Counsellors can't see margin, so they can't set it: the agency's markup rules apply.
  const price = await priceProposal(actor.agencyId, it, can(actor.role, 'cost.view') ? args.markupPct : undefined);
  const changedPrice = price.total !== p.pricePaise;
  const next = contentOf(it);
  const reopen = p.status === 'ACCEPTED' && tripChanged(p, next, price.total);
  // Proposals made from a ready-made package start with no lead: the first save creates it.
  await db.$transaction(async (tx) => {
    let leadId = p.leadId;
    if (!leadId) {
      leadId = (await tx.lead.create({ data: { ...leadFrom(it, args), agencyId: actor.agencyId, source: p.templateId ? 'template' : 'builder', status: 'QUOTED', createdById: actor.userId } })).id;
    }
    // Only if the status has not moved since it was read (booked, accepted or replaced meanwhile).
    const saved = await tx.proposal.updateMany({
      where: { id: p.id, status: p.status },
      data: {
        ...next,
        ...price.record,
        leadId,
        // Saving changes answers the customer's change request, so the "Changes asked" flag clears.
        changesRequestedAt: null,
        // Keep the currency and rate locked at first save; older rows get locked now.
        ...(p.fxRate != null ? { currency: p.currency, fxRate: p.fxRate } : {}),
        ...(reopen ? { status: 'SENT', acceptedAt: null } : {}),
        // An acceptance that stands keeps the exchange rate and validity the customer accepted.
        ...(p.status === 'ACCEPTED' && !reopen ? { currency: p.currency, fxRate: p.fxRate, validUntil: p.validUntil } : {}),
      },
    });
    if (!saved.count) throw new Error('This proposal changed while you were editing. Reload the page and try again.');
    if (p.leadId) {
      const name = args.customerName?.trim();
      await tx.lead.update({
        where: { id: p.leadId },
        data: {
          ...(name ? { customerName: name } : {}),
          ...(args.customerEmail !== undefined ? { customerEmail: args.customerEmail || null } : {}),
          ...(args.customerPhone !== undefined ? { customerPhone: args.customerPhone || null } : {}),
          destinations: it.destinations.map((d) => d.cityCode).join(','),
          travelDate: new Date(it.intake.departureDate),
          nights: it.destinations.reduce((s, d) => s + d.nights, 0),
        },
      });
      await tx.leadNote.create({ data: { leadId: p.leadId, authorId: actor.userId, kind: 'SYSTEM', body: `Updated ${p.code}${changedPrice ? ' with a new price' : ''}${reopen ? '. The customer needs to accept it again.' : ''}` } });
    }
  });
  await computeAndRecordCommissions(p.id);
  return { id: p.id, code: p.code, shareToken: p.shareToken, status: reopen ? 'SENT' : p.status };
}

/** A new lead's fields from the trip and the customer typed in the save dialog. */
function leadFrom(it: Itinerary, args: Pick<SaveProposalArgs, 'customerName' | 'customerEmail' | 'customerPhone'>) {
  return {
    customerName: args.customerName?.trim() || 'Unknown customer',
    customerEmail: args.customerEmail || null,
    customerPhone: args.customerPhone || null,
    destinations: it.destinations.map((d) => d.cityCode).join(','),
    originCity: it.intake.leavingFromName || null,
    travelDate: new Date(it.intake.departureDate),
    nights: it.destinations.reduce((s, d) => s + d.nights, 0),
  };
}

function tripName(it: Itinerary): string {
  const cities = it.destinations.map((d) => d.cityName).join(' + ');
  const nights = it.destinations.reduce((s, d) => s + d.nights, 0);
  return `${cities} · ${nights}N`;
}

export async function saveProposal(args: SaveProposalArgs): Promise<{ id: string; code: string; shareToken: string; status: string }> {
  const actor = await requirePermission('trip.build');
  const it = await tripForSave(actor.agencyId, args.itinerary);

  // The builder's price is the supplier-net total; the agent's markup goes on top at save.
  const price = await priceProposal(actor.agencyId, it, can(actor.role, 'cost.view') ? args.markupPct : undefined);

  // A trip started from a lead (/itinerary/new?lead=) is saved against that lead.
  const existing = it.intake.leadId
    ? await db.lead.findFirst({ where: { id: it.intake.leadId, agencyId: actor.agencyId, ...leadScope(actor) } })
    : null;

  // Lead and proposal together, so a failed save leaves no stray lead. A code clash retries the whole thing.
  const proposal = await retryOnCodeClash(() => db.$transaction(async (tx) => {
    let leadId: string;
    if (existing) {
      const name = args.customerName?.trim();
      await tx.lead.update({
        where: { id: existing.id },
        data: {
          ...(name && name !== 'Unknown customer' ? { customerName: name } : {}),
          ...(args.customerEmail ? { customerEmail: args.customerEmail } : {}),
          ...(args.customerPhone ? { customerPhone: args.customerPhone } : {}),
          destinations: it.destinations.map((d) => d.cityCode).join(','),
          travelDate: new Date(it.intake.departureDate),
          nights: it.destinations.reduce((s, d) => s + d.nights, 0),
          ...(existing.status === 'NEW' || existing.status === 'FOLLOWUP' || existing.status === 'LOST' ? { status: 'QUOTED' } : {}),
        },
      });
      leadId = existing.id;
    } else {
      leadId = (await tx.lead.create({ data: { ...leadFrom(it, args), agencyId: actor.agencyId, source: 'builder', status: 'QUOTED', createdById: actor.userId } })).id;
    }
    return createProposalWithCode({
      agencyId: actor.agencyId,
      ownerUserId: actor.userId,
      leadId,
      ...contentOf(it),
      ...price.record,
      shareToken: genShareToken(),
      status: 'DRAFT',
    }, tx);
  }));
  if (existing) {
    await db.leadNote.create({ data: { leadId: existing.id, authorId: actor.userId, kind: 'SYSTEM', body: `Saved ${proposal.code}` } });
  }

  // Record commission ledger entries (platform revenue)
  await computeAndRecordCommissions(proposal.id);

  return { id: proposal.id, code: proposal.code, shareToken: proposal.shareToken, status: proposal.status };
}

/**
 * Delete a draft that no customer has seen. Anything sent, opened, paid, booked, invoiced or part of a
 * version chain stays. The lead is kept. The status is checked again inside the delete itself.
 */
export async function deleteDraft(id: string): Promise<string> {
  const actor = await requirePermission('trip.build');
  const p = await db.proposal.findFirst({
    where: {
      id, agencyId: actor.agencyId, ...proposalScope(actor),
      status: 'DRAFT', sentAt: null, firstViewedAt: null, paidPaise: 0n, revisedFromId: null, supersededById: null,
      bookings: { none: {} }, customerPayments: { none: {} }, invoices: { none: {} },
    },
    select: { id: true, code: true, leadId: true },
  });
  if (!p) throw new Error('Only a draft that was never sent can be deleted.');
  await db.$transaction(async (tx) => {
    await tx.commissionEntry.deleteMany({ where: { proposalId: p.id } });
    const gone = await tx.proposal.deleteMany({ where: { id: p.id, status: 'DRAFT', sentAt: null, firstViewedAt: null } });
    if (!gone.count) throw new Error('This proposal was just sent, so it was not deleted.');
    if (p.leadId) await tx.leadNote.create({ data: { leadId: p.leadId, authorId: actor.userId, kind: 'SYSTEM', body: `Deleted draft ${p.code}` } });
  });
  return p.code;
}

export interface ProposalListFilter {
  q?: string;            // code, trip name, customer name/email/phone, destination name or code
  status?: string;       // a status, or 'EXPIRED' (open quotes past their validity)
  mine?: boolean;        // only proposals the actor owns
  page?: number;         // 1-based
}

export const PROPOSALS_PAGE_SIZE = 25;
const OPEN_STATUSES = ['DRAFT', 'SENT', 'VIEWED'];

/** Search terms for a text box: case-insensitive, and a city name also matches its stored code ("paris" -> PAR). */
function cityCodesFor(q: string): string[] {
  return q.length >= 2 ? searchCities(q, 10).map((c) => c.code) : [];
}

export async function listProposals(filter: ProposalListFilter = {}) {
  const actor = await requireAgency();
  const and: Prisma.ProposalWhereInput[] = [{ agencyId: actor.agencyId }, proposalScope(actor)];
  if (filter.mine) and.push({ ownerUserId: actor.userId });
  if (filter.status === 'EXPIRED') {
    const days = await validityOf(actor.agencyId);
    and.push({ status: { in: OPEN_STATUSES }, OR: [{ validUntil: { lt: new Date() } }, { validUntil: null, createdAt: { lt: new Date(Date.now() - Math.max(1, days ?? 7) * DAY_MS) } }] });
  } else if (filter.status) {
    and.push({ status: filter.status });
  }
  const q = filter.q?.trim();
  if (q) {
    const ci = { contains: q, mode: 'insensitive' as const };
    and.push({ OR: [
      { code: ci }, { name: ci },
      { lead: { customerName: ci } }, { lead: { customerEmail: ci } }, { lead: { customerPhone: ci } },
      { lead: { destinations: ci } },
      ...cityCodesFor(q).map((code) => ({ lead: { destinations: { contains: code } } })),
    ] });
  }
  const where: Prisma.ProposalWhereInput = { AND: and };
  const page = Math.max(1, Math.floor(filter.page ?? 1) || 1);
  // List columns only: the itinerary JSON is large and only needed when a single proposal is opened.
  const [rows, total] = await Promise.all([
    db.proposal.findMany({
      where, orderBy: { createdAt: 'desc' }, take: PROPOSALS_PAGE_SIZE, skip: (page - 1) * PROPOSALS_PAGE_SIZE,
      select: {
        id: true, code: true, name: true, status: true, version: true, ownerUserId: true,
        travelDate: true, createdAt: true, validUntil: true, sentAt: true, firstViewedAt: true,
        pricePaise: true, netCostPaise: true, shareToken: true,
        paidPaise: true, depositPaise: true, changesRequestedAt: true,
        lead: { select: { customerName: true, customerEmail: true, customerPhone: true } },
        ownerUser: { select: { name: true, email: true } },
      },
    }),
    db.proposal.count({ where }),
  ]);
  return { rows, total, page, pageSize: PROPOSALS_PAGE_SIZE };
}

export async function getProposal(id: string) {
  const actor = await requireAgency();
  return db.proposal.findFirst({ where: { id, agencyId: actor.agencyId, ...proposalScope(actor) }, include: { lead: true } });
}

/** The priced/content columns a copy or revision starts from (repriced when the agent saves it). */
function copyOf(src: Prisma.ProposalGetPayload<object>, validityDays: number | null | undefined) {
  return {
    name: src.name, travelDate: src.travelDate, nationality: src.nationality, travelers: src.travelers,
    destinations: src.destinations, days: src.days, flights: src.flights, visa: src.visa, insurance: src.insurance,
    netCostPaise: src.netCostPaise, markupPaise: src.markupPaise, pricePaise: src.pricePaise, pricePerAdultPaise: src.pricePerAdultPaise,
    gstPaise: src.gstPaise, tcsPaise: src.tcsPaise, taxJson: src.taxJson, currency: src.currency, fxRate: src.fxRate,
    validUntil: quoteValidUntil(validityDays),
    shareToken: genShareToken(),
    status: 'DRAFT',
  };
}

const validityOf = async (agencyId: string) => (await db.agency.findUnique({ where: { id: agencyId }, select: { quoteValidityDays: true } }))?.quoteValidityDays;

/** Copy as a new draft for a new customer: it gets its own lead, so editing the copy never changes the original's customer. */
export async function duplicateProposal(sourceId: string): Promise<{ id: string; code: string } | null> {
  const actor = await requirePermission('trip.build');
  const src = await db.proposal.findFirst({ where: { id: sourceId, agencyId: actor.agencyId, ...proposalScope(actor) }, include: { lead: true } });
  if (!src) return null;
  const days = await validityOf(actor.agencyId);
  const copy = await retryOnCodeClash(() => db.$transaction(async (tx) => {
    const lead = src.lead ? await tx.lead.create({
      data: {
        agencyId: actor.agencyId, customerName: src.lead.customerName, customerEmail: src.lead.customerEmail, customerPhone: src.lead.customerPhone,
        destinations: src.lead.destinations, originCity: src.lead.originCity, travelDate: src.lead.travelDate, nights: src.lead.nights,
        source: 'builder', status: 'QUOTED', createdById: actor.userId,
      },
    }) : null;
    return createProposalWithCode({ ...copyOf(src, days), agencyId: actor.agencyId, ownerUserId: actor.userId, leadId: lead?.id ?? null, templateId: src.templateId }, tx);
  }));
  if (src.leadId) {
    await db.leadNote.create({ data: { leadId: src.leadId, authorId: actor.userId, kind: 'SYSTEM', body: `Duplicated ${src.code} → ${copy.code}` } });
  }
  await computeAndRecordCommissions(copy.id);
  return { id: copy.id, code: copy.code };
}

/**
 * Create a revised version: a linked copy with version+1, same lead. The source is marked SUPERSEDED
 * and points at the new version, so the customer's old link opens the latest one.
 */
export async function reviseProposal(sourceId: string): Promise<{ id: string; code: string } | null> {
  const actor = await requirePermission('trip.build');
  const src = await db.proposal.findFirst({ where: { id: sourceId, agencyId: actor.agencyId, ...proposalScope(actor) } });
  if (!src) return null;
  // A booked trip keeps its voucher; a replaced version is revised from its latest version instead.
  if (src.status === 'BOOKED' || src.status === 'SUPERSEDED') return null;
  const days = await validityOf(actor.agencyId);
  const next = await retryOnCodeClash(() => db.$transaction(async (tx) => {
    const created = await createProposalWithCode({
      ...copyOf(src, days), agencyId: actor.agencyId, ownerUserId: src.ownerUserId ?? actor.userId, leadId: src.leadId, templateId: src.templateId,
      version: src.version + 1, revisedFromId: src.id,
      // Same customer, same trip: what they already paid (and the deposit asked) carries over (a copy starts at 0).
      paidPaise: src.paidPaise, depositPaise: src.depositPaise,
    }, tx);
    // Only retire a version that is still open: two quick clicks must not chain two revisions.
    const r = await tx.proposal.updateMany({ where: { id: src.id, status: { notIn: ['BOOKED', 'SUPERSEDED'] } }, data: { status: 'SUPERSEDED', supersededById: created.id } });
    if (r.count === 0) throw new Error('This proposal was just changed. Reload the page and try again.');
    return created;
  }));
  if (src.leadId) {
    await db.leadNote.create({ data: { leadId: src.leadId, authorId: actor.userId, kind: 'SYSTEM', body: `Revised ${src.code} → ${next.code} (v${next.version})` } });
  }
  await computeAndRecordCommissions(next.id);
  return { id: next.id, code: next.code };
}

/** Marks proposals as sent to the customer (the agent shared the link). Drafts move to SENT; sentAt is set once. */
export async function markProposalSent(proposalId: string): Promise<boolean> {
  const actor = await requirePermission('trip.build');
  const p = await db.proposal.findFirst({ where: { id: proposalId, agencyId: actor.agencyId, ...proposalScope(actor) }, select: { id: true, status: true, sentAt: true } });
  if (!p) return false;
  await db.proposal.update({
    where: { id: p.id },
    data: { ...(p.status === 'DRAFT' ? { status: 'SENT' } : {}), ...(p.sentAt ? {} : { sentAt: new Date() }) },
  });
  return true;
}

export interface LeadListFilter {
  q?: string; status?: string;
  page?: number;
  /** Only leads whose follow-up is due on or before this cutoff (see lib/leads/form followUpDueCutoff). */
  dueBy?: Date;
  /** Only leads assigned to this user. */
  assigneeId?: string;
  from?: Date; to?: Date;       // created between (inclusive)
  /** Page size; the CSV export asks for one big page. */
  take?: number;
}

export const LEADS_PAGE_SIZE = 50;

/** Headline numbers for the leads page: every lead the actor may see, whatever the list filter. */
export async function leadStats() {
  const actor = await requireAgency();
  const where: Prisma.LeadWhereInput = { AND: [{ agencyId: actor.agencyId }, leadScope(actor)] };
  const [byStatus, last] = await Promise.all([
    db.lead.groupBy({ by: ['status'], where, _count: { _all: true } }),
    db.lead.findFirst({ where, orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
  ]);
  const count = (s: string) => byStatus.find((r) => r.status === s)?._count._all ?? 0;
  return { total: byStatus.reduce((n, r) => n + r._count._all, 0), booked: count('BOOKED'), lastAt: last?.createdAt ?? null };
}

export async function listLeads(filter: LeadListFilter = {}) {
  const actor = await requireAgency();
  const and: Prisma.LeadWhereInput[] = [{ agencyId: actor.agencyId }, leadScope(actor)];
  if (filter.status) and.push({ status: filter.status });
  if (filter.assigneeId) and.push({ assigneeId: filter.assigneeId });
  if (filter.dueBy) {
    and.push({ followUpAt: { lte: filter.dueBy } });
    if (!filter.status) and.push({ status: { notIn: ['BOOKED', 'LOST'] } });
  }
  if (filter.from || filter.to) and.push({ createdAt: { ...(filter.from && { gte: filter.from }), ...(filter.to && { lte: filter.to }) } });
  const q = filter.q?.trim();
  if (q) {
    const ci = { contains: q, mode: 'insensitive' as const };
    and.push({ OR: [
      { customerName: ci }, { customerEmail: ci }, { customerPhone: ci }, { destinations: ci }, { originCity: ci },
      ...cityCodesFor(q).map((code) => ({ destinations: { contains: code } })),
    ] });
  }
  const where: Prisma.LeadWhereInput = { AND: and };
  const pageSize = filter.take ?? LEADS_PAGE_SIZE;
  const page = Math.max(1, Math.floor(filter.page ?? 1) || 1);
  const [rows, total] = await Promise.all([
    db.lead.findMany({
      where, orderBy: filter.dueBy ? { followUpAt: 'asc' } : { createdAt: 'desc' },
      include: {
        // Newest first, so proposals[0] is the latest quote; all of them, for the quote count and delete lock.
        proposals: { orderBy: { createdAt: 'desc' }, select: { id: true, code: true, pricePaise: true, status: true } },
        assignee: { select: { id: true, name: true, email: true } },
      },
      take: pageSize, skip: (page - 1) * pageSize,
    }),
    db.lead.count({ where }),
  ]);
  return { rows, total, page, pageSize };
}

// Convert a DB Proposal row back into a runtime Itinerary (best-effort)
export function proposalToItinerary(p: Awaited<ReturnType<typeof getProposal>>): Itinerary | null {
  if (!p) return null;
  const travelers = JSON.parse(p.travelers);
  // The home city is kept on the lead (saveProposal writes Lead.originCity).
  const origin = (p as { lead?: { originCity?: string | null } | null }).lead?.originCity ?? '';
  return {
    id: p.id,
    createdAt: p.createdAt.toISOString(),
    intake: {
      destinations: (JSON.parse(p.destinations) as any[]).map((d) => ({ cityCode: d.cityCode, cityName: d.cityName, countryCode: d.countryCode ?? '', nights: d.nights })),
      leavingFromCode: travelers.leavingFromCode || findCityCodeByName(travelers.leavingFromName || origin) || '',
      leavingFromName: travelers.leavingFromName || origin,
      nationality: p.nationality,
      departureDate: p.travelDate.toISOString().slice(0, 10),
      rooms: travelers.rooms,
      starRating: travelers.starRating,
      addTransfers: travelers.addTransfers ?? true,
    },
    destinations: JSON.parse(p.destinations),
    days: JSON.parse(p.days),
    visa: JSON.parse(p.visa),
    // Insurance is not sold: an old trip's insurance line is ignored everywhere (never shown, never charged).
    insurance: { ...JSON.parse(p.insurance || '{}'), included: false, pricePaise: 0 },
    flights: p.flights ? JSON.parse(p.flights) : undefined,
    pricePaise: Number(p.pricePaise),
    pricePerAdultPaise: Number(p.pricePerAdultPaise),
    currency: p.currency as 'INR',
    status: p.status.toLowerCase() as Itinerary['status'],
  };
}
