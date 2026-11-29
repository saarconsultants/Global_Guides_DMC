// Pure: the numbers and parties printed on a GST tax invoice (no DB). Checked by common.check.ts.
//
// Amounts: when the quote stored GST/TCS (they are inside Proposal.pricePaise), the invoice uses
// exactly those. A quote saved before tax was switched on carried the "taxes as applicable" note,
// so its price is the value before tax and GST/TCS are added on top with the agency's rates.

import { computeTax } from '@/lib/tax';
import { gstSplit, isOverseasTrip } from './common';
import type { InvoiceSnapshot } from './invoice';

export interface InvoiceAgency {
  name: string; legalName?: string | null; gstin?: string | null; pan?: string | null; address?: string | null; stateCode?: string | null;
  supportEmail?: string | null; email?: string | null; supportPhone?: string | null; contact?: string | null; website?: string | null;
  gstPct: number; gstBasis: string; tcsPct: number; paymentTermsText?: string | null; primaryColor?: string | null;
}
export interface InvoiceProposal {
  code: string; name: string; travelDate: Date; pricePaise: bigint; netCostPaise: bigint; gstPaise: bigint; tcsPaise: bigint; taxJson?: string | null;
  travelers: string; destinations: string;
  lead?: { customerName: string; customerEmail?: string | null; customerPhone?: string | null; billingName?: string | null; customerGstin?: string | null; customerPan?: string | null; billingAddress?: string | null } | null;
}

/** Tax invoices are on only with a GSTIN and a GST rate above zero. */
export const invoiceAvailable = (a: { gstin?: string | null; gstPct: number }) => !!a.gstin?.trim() && a.gstPct > 0;

const parse = <T,>(s: string | null | undefined, fallback: T): T => { try { return s ? (JSON.parse(s) as T) : fallback; } catch { return fallback; } };
const stateOf = (gstin?: string | null) => (gstin && /^\d{2}/.test(gstin.trim()) ? gstin.trim().slice(0, 2) : null);

export function invoiceAmounts(p: Pick<InvoiceProposal, 'pricePaise' | 'netCostPaise' | 'gstPaise' | 'tcsPaise' | 'taxJson' | 'destinations'>, a: Pick<InvoiceAgency, 'gstPct' | 'gstBasis' | 'tcsPct'>) {
  const price = Number(p.pricePaise), net = Number(p.netCostPaise);
  const storedGst = Number(p.gstPaise), storedTcs = Number(p.tcsPaise);
  const used = parse<{ gstPct?: number; gstBasis?: string; tcsPct?: number }>(p.taxJson, {});
  const overseas = isOverseasTrip(parse<Array<{ cityCode?: string }>>(p.destinations, []).map((d) => d.cityCode ?? ''));
  if (storedGst > 0 || storedTcs > 0) {
    const settings = { gstPct: used.gstPct ?? a.gstPct, gstBasis: used.gstBasis ?? a.gstBasis, tcsPct: used.tcsPct ?? a.tcsPct };
    const sell = price - storedGst - storedTcs;
    const t = computeTax(settings, { sellPaise: sell, netPaise: net, overseas });
    return { sell, taxable: storedGst ? t.gstBasePaise || sell : 0, gst: storedGst, tcs: storedTcs, total: price, gstPct: settings.gstPct, tcsPct: settings.tcsPct, gstBasis: settings.gstBasis };
  }
  const t = computeTax(a, { sellPaise: price, netPaise: net, overseas });
  return { sell: price, taxable: t.gstBasePaise, gst: t.gstPaise, tcs: t.tcsPaise, total: t.totalPaise, gstPct: a.gstPct, tcsPct: t.tcsPaise ? a.tcsPct : 0, gstBasis: a.gstBasis };
}

export function buildInvoiceSnapshot(p: InvoiceProposal, a: InvoiceAgency, opts: { number: string; issuedAt: Date; bookingCode?: string | null }): InvoiceSnapshot {
  const m = invoiceAmounts(p, a);
  const sellerState = a.stateCode?.trim() || stateOf(a.gstin);
  const buyerState = stateOf(p.lead?.customerGstin);
  const split = gstSplit(m.gst, sellerState, buyerState);
  const rooms = parse<{ rooms?: Array<{ adults: number; children?: number }> }>(p.travelers, {}).rooms ?? [];
  const adults = rooms.reduce((s, r) => s + (r.adults || 0), 0), children = rooms.reduce((s, r) => s + (r.children || 0), 0);
  return {
    number: opts.number,
    issuedAt: opts.issuedAt.toISOString(),
    seller: {
      name: a.legalName?.trim() || a.name, tradeName: a.name, gstin: a.gstin?.trim() || null, pan: a.pan || null, address: a.address || null,
      stateCode: sellerState, email: a.supportEmail ?? a.email ?? null, phone: a.supportPhone ?? a.contact ?? null, website: a.website || null,
    },
    buyer: {
      name: p.lead?.billingName?.trim() || p.lead?.customerName || 'Customer', gstin: p.lead?.customerGstin || null, pan: p.lead?.customerPan || null,
      address: p.lead?.billingAddress || null, stateCode: buyerState, email: p.lead?.customerEmail || null, phone: p.lead?.customerPhone || null,
    },
    proposalCode: p.code,
    bookingCode: opts.bookingCode ?? null,
    tripName: p.name,
    travelDate: p.travelDate.toISOString().slice(0, 10),
    travellers: `${adults} adult${adults !== 1 ? 's' : ''}${children ? ` + ${children} child${children !== 1 ? 'ren' : ''}` : ''}`,
    description: `Tour package: ${p.name}`,
    sellPaise: m.sell,
    gstBasis: m.gstBasis === 'MARKUP' ? 'MARKUP' : 'TOTAL',
    taxablePaise: m.taxable,
    gstPct: m.gstPct,
    gstPaise: m.gst,
    cgstPaise: split.cgst, sgstPaise: split.sgst, igstPaise: split.igst,
    tcsPct: m.tcsPct,
    tcsPaise: m.tcs,
    totalPaise: m.total,
    placeOfSupply: buyerState ?? sellerState,
    paymentTermsText: a.paymentTermsText || null,
    primaryColor: a.primaryColor ?? null,
  };
}
