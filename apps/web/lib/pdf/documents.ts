// Server-side loading and rendering of every customer document (proposal, voucher, flyer, tax
// invoice). The routes stay thin and the same code serves "Email to customer" attachments.
// Nothing here is fetched while react-pdf renders: the logo and hotel photos are embedded first,
// and only the Archivo font comes from the network (with a fonts-off fallback render).

import { renderToBuffer } from '@react-pdf/renderer';
import type { Day } from '@/lib/itinerary/types';
import type { Agency, Booking, Invoice, ItineraryTemplate, Lead, Proposal } from '@prisma/client';
import { db } from '@/lib/db/client';
import { proposalToItinerary, proposalValidUntil } from '@/lib/db/proposals';
import { proposalMoney } from '@/lib/db/share';
import { proposalScope, LOOK_ONLY } from '@/lib/auth/permissions';
import type { ActorContext } from '@/lib/auth/ctx';
import { claimOnce } from '@/lib/db/idempotency';
import { getDisplayRate } from '@/lib/fx-display';
import { promoSrc, regionSrc } from '@/lib/promos';
import { leamigoBookingLive } from '@gg/leamigo';
import { productOf } from '@/lib/bookings/leamigo';
import { buildProposalPdf, type PdfAgency } from './proposal';
import { buildVoucherPdf, type VoucherLiveDetails, type VoucherSupplierItem } from './voucher';
import { buildFlyer } from './flyer';
import { buildInvoicePdf, type InvoiceSnapshot } from './invoice';
import { buildInvoiceSnapshot, invoiceAvailable } from './invoice-data';
import { isSafeImageUrl } from '@/lib/safe-url';
import { resolvePdfLogo } from './logo';
import { embedItineraryImages, toDataUrl } from './embed-images';
import { registerPdfDisplayFont } from './fonts';
import { flyerPricePaise, invoiceNumber, pdfFileName, printableName } from './common';

export class PdfError extends Error {
  constructor(message: string, public status: number) { super(message); this.name = 'PdfError'; }
}

export interface PdfFile { buffer: Buffer; filename: string }

type ProposalRow = Proposal & { lead: Lead | null };

const withTimeout = <T,>(promise: Promise<T>, ms: number, what: string) =>
  Promise.race([promise, new Promise<never>((_, rej) => setTimeout(() => rej(new Error(`${what} timed out`)), ms))]);

/** Agency fields every document prints (legal details only when filled in). */
export function pdfAgency(a: Agency, logoUrl: string | null): PdfAgency & { emergencyPhone: string | null } {
  return {
    name: a.name, tagline: a.tagline, logoUrl, primaryColor: a.primaryColor, accentColor: a.accentColor,
    supportEmail: a.supportEmail ?? a.email, supportPhone: a.supportPhone ?? a.contact, footerText: a.footerText,
    legalName: a.legalName, gstin: a.gstin, address: a.address, website: a.website,
    termsText: a.termsText, cancellationText: a.cancellationText, paymentTermsText: a.paymentTermsText,
    emergencyPhone: a.emergencyPhone,
  };
}

const parse = <T,>(s: string | null | undefined): T | null => { try { return s ? (JSON.parse(s) as T) : null; } catch { return null; } };

// ── Proposal ────────────────────────────────────────────────────────────────

/** The proposal this staff member may open (agency + counsellor scope), or null. */
export function findProposalFor(actor: Pick<ActorContext, 'role' | 'userId'> & { agencyId: string }, id: string) {
  return db.proposal.findFirst({ where: { id, agencyId: actor.agencyId, ...proposalScope(actor) }, include: { lead: true } });
}

export async function renderProposalPdf(p: ProposalRow, agency: Agency, origin: string): Promise<PdfFile> {
  const itinerary = proposalToItinerary(p);
  if (!itinerary) throw new PdfError('This proposal could not be read.', 422);
  // Quotes lock their currency and rate; older rows (no fxRate) use today's rate for the agency currency.
  // Same rule as the customer share page (proposalMoney), so the PDF and the link show the same price.
  const { currency, rate } = await proposalMoney({ currency: p.currency, fxRate: p.fxRate, agency });
  const taxUsed = parse<{ gstPct?: number; tcsPct?: number }>(p.taxJson) ?? {};

  registerPdfDisplayFont();
  const [logoUrl, withImages] = await Promise.all([
    resolvePdfLogo(agency.logoUrl, origin),
    embedItineraryImages(itinerary, { perImageMs: 3000, max: 12 }),
  ]);
  const base = {
    agency: pdfAgency(agency, logoUrl),
    code: p.code,
    version: p.version,
    customerName: p.lead?.customerName ?? null,
    currency, rate, rateLocked: !!p.fxRate,
    shareUrl: `${origin}/p/${p.shareToken}`,
    quotedAt: p.createdAt.toISOString(),
    validUntil: proposalValidUntil(p, agency.quoteValidityDays).toISOString(),
    tax: { gstPaise: Number(p.gstPaise), tcsPaise: Number(p.tcsPaise), gstPct: taxUsed.gstPct, tcsPct: taxUsed.tcsPct, breakdown: agency.showTaxBreakdown },
    itinerary: withImages,
  };
  let buffer: Buffer;
  try {
    // Remote display font: never let a slow font CDN hang the download.
    buffer = await withTimeout(renderToBuffer(buildProposalPdf({ ...base, images: true, fonts: true })), 6_000, 'proposal render');
  } catch (e) {
    console.error('[proposal-pdf] rich render failed, using the plain one:', (e as Error)?.message ?? e);
    try {
      buffer = await withTimeout(renderToBuffer(buildProposalPdf({ ...base, images: false, fonts: false })), 4_000, 'plain proposal render');
    } catch (e2) {
      console.error('[proposal-pdf] plain render failed:', (e2 as Error)?.message ?? e2);
      throw new PdfError('The PDF could not be made just now. Try again in a minute.', 503);
    }
  }
  return { buffer, filename: pdfFileName(printableName(p.lead?.customerName) || null, p.name, p.code) };
}

// ── Voucher ─────────────────────────────────────────────────────────────────

/** Ticket codes, meeting points and driver for confirmed transfer/activity bookings (4s cap, best effort). */
async function liveDetails(items: VoucherSupplierItem[]): Promise<Record<string, VoucherLiveDetails>> {
  const lm = items.filter((x): x is Extract<VoucherSupplierItem, { supplier: 'LEAMIGO' }> => x.supplier === 'LEAMIGO' && x.status === 'CONFIRMED' && !!x.reference);
  const got = await Promise.allSettled(lm.map((x) => withTimeout(leamigoBookingLive(productOf(x), x.reference!), 4_000, 'supplier details')));
  const out: Record<string, VoucherLiveDetails> = {};
  got.forEach((r, i) => {
    if (r.status !== 'fulfilled') return;
    const v = r.value;
    out[lm[i]!.reference!] = {
      voucherCodes: v.voucherCodes, meetingPoints: v.meetingPoints, voucherUrl: v.voucherUrl,
      driver: v.driver ? { name: v.driver.name, phone: v.driver.phone, vehicle: v.driver.vehicle, plate: v.driver.plate } : undefined,
      travelDate: v.travelDate, travelTime: v.travelTime,
    };
  });
  return out;
}

export async function renderVoucherPdf(booking: Booking & { proposal: ProposalRow }, agency: Agency, origin: string): Promise<PdfFile> {
  const itinerary = proposalToItinerary(booking.proposal);
  if (!itinerary) throw new PdfError('This booking’s trip could not be read.', 422);
  let items: VoucherSupplierItem[] = [];
  if (booking.supplierJson) {
    const parsed = parse<VoucherSupplierItem[]>(booking.supplierJson);
    // A damaged record must not print a voucher that looks complete.
    if (!Array.isArray(parsed)) throw new PdfError('This booking’s supplier records are damaged. Contact Global Guides support.', 422);
    items = parsed;
  }
  const [logoUrl, live] = await Promise.all([
    resolvePdfLogo(agency.logoUrl, origin),
    booking.status === 'CANCELLED' ? Promise.resolve({}) : liveDetails(items),
  ]);
  const buffer = await withTimeout(renderToBuffer(buildVoucherPdf({
    agency: pdfAgency(agency, logoUrl),
    code: booking.proposal.code,
    bookedAt: booking.bookedAt.toISOString(),
    status: booking.status,
    isTest: booking.isTest,
    customerName: booking.proposal.lead?.customerName ?? null,
    pnrs: booking.pnrs,
    guests: parse(booking.guestsJson),
    contact: parse(booking.contactJson),
    itinerary,
    supplierItems: items,
    live,
  })), 8_000, 'voucher render').catch((e) => {
    if (e instanceof PdfError) throw e;
    console.error('[voucher] render failed:', (e as Error)?.message ?? e);
    throw new PdfError('The voucher could not be made just now. Try again in a minute.', 503);
  });
  const name = printableName(booking.proposal.lead?.customerName);
  return { buffer, filename: pdfFileName(booking.isTest ? 'TEST-Voucher' : 'Voucher', name || null, booking.proposal.code) };
}

// ── Flyer ───────────────────────────────────────────────────────────────────

/** "Day 2 · Paris - Louvre Museum, Seine cruise" lines from a template's day plan. */
function flyerDays(daysJson: string): string[] {
  const days = parse<Day[]>(daysJson) ?? [];
  return days.map((d) => {
    const acts = (['morning', 'afternoon', 'evening'] as const).map((sl) => d[sl]?.name).filter(Boolean);
    const what = acts.length ? acts.join(', ') : d.type === 'arrival' ? 'Arrival' : d.type === 'departure' ? 'Departure' : d.type === 'transit' ? `Travel from ${d.fromCityName ?? 'the last city'}` : 'At leisure';
    return `Day ${d.dayNo} · ${d.cityName} - ${what}`;
  });
}

export async function renderFlyerPdf(t: ItineraryTemplate, agency: Agency, origin: string): Promise<PdfFile> {
  const destinations = parse<Array<{ cityCode: string; cityName: string; nights: number }>>(t.destinations) ?? [];
  const currency = agency.currency || 'INR';
  const heroRaw = t.hero ?? (destinations[0] ? promoSrc(`${destinations[0].cityName.toLowerCase().replace(/[^a-z]+/g, '-')}.jpg`) : null) ?? regionSrc(t.region);
  const heroUrl = heroRaw ? (heroRaw.startsWith('/') ? `${origin}${heroRaw}` : isSafeImageUrl(heroRaw) ? heroRaw : null) : null;
  const [logoUrl, hero, rate] = await Promise.all([
    resolvePdfLogo(agency.logoUrl, origin),
    heroUrl ? toDataUrl(heroUrl, 3000, heroUrl.startsWith(origin + '/')) : Promise.resolve(null),
    currency === 'INR' ? Promise.resolve(1) : getDisplayRate(currency),
  ]);
  const buffer = await withTimeout(renderToBuffer(buildFlyer({
    agency: pdfAgency(agency, logoUrl),
    template: { title: t.title, blurb: t.blurb, region: t.region, category: t.category, totalNights: t.totalNights, destinations, priceNote: t.priceNote },
    pricePaise: flyerPricePaise(t.startingPricePaise, agency, destinations.map((d) => d.cityCode)),
    currency, rate, hero,
    days: flyerDays(t.daysJson),
  })), 8_000, 'flyer render').catch((e) => {
    console.error('[flyer] render failed:', (e as Error)?.message ?? e);
    throw new PdfError('The flyer could not be made just now. Try again in a minute.', 503);
  });
  return { buffer, filename: pdfFileName(t.title, agency.name) };
}

// ── Tax invoice ─────────────────────────────────────────────────────────────

/**
 * The proposal's tax invoice: the one already issued, or a new one with the next number from
 * Agency.invoicePrefix/invoiceSeq (allocated in the same transaction as the Invoice row).
 */
export async function getOrIssueInvoice(actor: ActorContext & { agencyId: string }, proposalId: string): Promise<Invoice> {
  const p = await db.proposal.findFirst({
    where: { id: proposalId, agencyId: actor.agencyId, ...proposalScope(actor) },
    include: { lead: true, bookings: { orderBy: { bookedAt: 'desc' }, select: { id: true, status: true, isTest: true } } },
  });
  if (!p) throw new PdfError('Proposal not found.', 404);
  const existing = await db.invoice.findFirst({ where: { proposalId: p.id, agencyId: actor.agencyId }, orderBy: { issuedAt: 'asc' } });
  if (existing) return existing;

  const agency = await db.agency.findUniqueOrThrow({ where: { id: actor.agencyId } });
  if (!invoiceAvailable(agency)) throw new PdfError('Add your GSTIN and a GST rate in Settings to issue tax invoices.', 409);
  if (p.status !== 'ACCEPTED' && p.status !== 'BOOKED') throw new PdfError('A tax invoice can be issued once the customer has accepted the trip.', 409);
  if (actor.impersonating) throw new PdfError(LOOK_ONLY, 403);
  const booking = p.bookings.find((b) => b.status !== 'CANCELLED') ?? null;
  // Same rule as the Bookings screen: only a live, real booking gets a tax invoice (and uses up an invoice number).
  if (!booking) throw new PdfError('A tax invoice can be issued once the trip is booked.', 409);
  if (booking.isTest) throw new PdfError('Test bookings don\u2019t get tax invoices.', 409);

  const issued = await db.$transaction(async (tx) => {
    // One invoice per proposal, even when two people click at once.
    if (!(await claimOnce(tx, `invoice:${p.id}`))) return null;
    const seq = await tx.agency.update({ where: { id: agency.id }, data: { invoiceSeq: { increment: 1 } }, select: { invoiceSeq: true, invoicePrefix: true } });
    const number = invoiceNumber(seq.invoicePrefix, seq.invoiceSeq);
    const issuedAt = new Date();
    const snap = buildInvoiceSnapshot(p, agency, { number, issuedAt, bookingCode: booking ? p.code : null });
    return tx.invoice.create({
      data: {
        agencyId: agency.id, proposalId: p.id, bookingId: booking?.id ?? null, number, issuedAt,
        taxablePaise: BigInt(snap.taxablePaise), gstPaise: BigInt(snap.gstPaise), tcsPaise: BigInt(snap.tcsPaise), totalPaise: BigInt(snap.totalPaise),
        snapshotJson: JSON.stringify(snap),
      },
    });
  });
  const inv = issued ?? (await db.invoice.findFirst({ where: { proposalId: p.id, agencyId: actor.agencyId }, orderBy: { issuedAt: 'asc' } }));
  if (!inv) throw new PdfError('The invoice could not be issued. Try again.', 409);
  return inv;
}

export async function renderInvoicePdf(inv: Invoice, agency: Agency, origin: string): Promise<PdfFile> {
  const snap = parse<InvoiceSnapshot>(inv.snapshotJson);
  if (!snap) throw new PdfError('This invoice record is damaged. Contact Global Guides support.', 422);
  const logoUrl = await resolvePdfLogo(agency.logoUrl, origin);
  const buffer = await withTimeout(renderToBuffer(buildInvoicePdf(snap, logoUrl)), 8_000, 'invoice render').catch(() => {
    throw new PdfError('The invoice could not be made just now. Try again in a minute.', 503);
  });
  return { buffer, filename: pdfFileName('Invoice', inv.number) };
}

/** Standard PDF response. `download` forces a save dialog (flyers); otherwise it opens in the browser. */
export function pdfResponse(file: PdfFile, download = false): Response {
  return new Response(new Uint8Array(file.buffer), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${file.filename}"`,
      'Cache-Control': 'private, no-store',
    },
  });
}

/** A short plain message for a failed PDF link (it opens in a new tab, so JSON would read as code). */
export function pdfErrorResponse(e: unknown): Response {
  if (e instanceof PdfError) return new Response(e.message, { status: e.status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  console.error('[pdf] unexpected error:', e);
  return new Response('Something went wrong making this PDF. Try again in a minute.', { status: 500, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
