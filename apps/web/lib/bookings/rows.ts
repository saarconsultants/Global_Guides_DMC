// Booking.supplierJson -> the rows the Bookings list and the booking page show. Server-only (pure).
// Supplier names are never put into agent-facing text here.
import type { SupplierRow } from '@/components/bookings/supplier-items';
import type { SupplierItem } from './confirm';
import { describeRules } from './leamigo';
import { supplierDateTime } from './dates';
import { formatTripDate, formatInr } from '@/lib/format';

// No amount (money hidden from this role): the date stays, the net fee does not.
const fee = (from: string, amount?: string) => `From ${supplierDateTime(from)} (hotel local time): ${amount ? `cancellation fee ${amount}` : 'cancellation charges apply'}`;

/** Cancellation terms as accepted at booking. Undefined when the row never stored them (older bookings). */
function termsOf(x: SupplierItem, money: boolean): string[] | undefined {
  if (x.supplier === 'LEAMIGO') {
    if (!x.cancellationRules) return undefined;
    return x.cancellationRules.length ? [describeRules(x.cancellationRules, x.product === 'activity' ? 'the activity' : 'pickup')] : [];
  }
  if (x.supplier === 'CONTRACT') return undefined;
  if (x.cancellationPolicies) return x.cancellationPolicies.map((c) => fee(c.from, money ? formatInr(c.amountPaise) : undefined));
  // Older Hotelbeds rows: the confirmation's own terms, in the supplier's currency.
  if (x.supplier === 'HOTELBEDS' && x.booking?.hotel?.rooms) {
    return x.booking.hotel.rooms.flatMap((r) => r.rates.flatMap((rt) => (rt.cancellationPolicies ?? []).map((c) => fee(c.from, money ? `${c.amount} ${x.booking!.currency}` : undefined))));
  }
  return undefined;
}

function guestsOf(x: SupplierItem): string | undefined {
  if (x.supplier === 'UNIFYSTAYS' || x.supplier === 'CONTRACT') return x.guests?.join(', ') || undefined;
  if (x.supplier === 'HOTELBEDS') return x.booking?.hotel?.rooms.flatMap((r) => r.paxes.map((p) => `${p.name ?? ''} ${p.surname ?? ''}`.trim())).filter(Boolean).join(', ') || undefined;
  return undefined;
}

/** Booking.pnrs for display: older rows were saved with supplier codes ("HB 123"); agents never see those. */
export const refsText = (pnrs: string | null) => pnrs?.replace(/\b(HB|US|LM) /g, '') || null;

/** money: false (roles without cost.view) leaves every supplier net amount out of the rows sent to the browser. */
export function supplierRows(json: string | null, opts: { detail?: boolean; money?: boolean } = {}): SupplierRow[] {
  const money = opts.money !== false;
  if (!json) return [];
  let items: SupplierItem[];
  try { items = JSON.parse(json) as SupplierItem[]; } catch { return []; }
  return items.map((x): SupplierRow => {
    const common: SupplierRow = {
      supplier: x.supplier, status: x.status, reference: x.reference, netPaise: money ? x.netPaise : 0, error: x.error,
      cancellation: money || !x.cancellation ? x.cancellation : { at: x.cancellation.at, feePaise: 0, refundPaise: 0 },
      title: '', detail: '',
      ...(opts.detail ? { terms: termsOf(x, money), guests: guestsOf(x), ...(money ? { chargedPaise: x.chargedPaise ?? x.netPaise } : {}) } : {}),
    };
    if (x.supplier === 'HOTELBEDS') return { ...common, title: x.hotelName, detail: `${x.cityName} · ${formatTripDate(x.checkIn)} → ${formatTripDate(x.checkOut)}` };
    if (x.supplier === 'UNIFYSTAYS') return { ...common, idempotencyKey: x.idempotencyKey, title: x.hotelName, detail: `${x.cityName} · ${formatTripDate(x.checkIn)} → ${formatTripDate(x.checkOut)}${x.roomName ? ` · ${x.roomName}` : ''}${x.hotelConfirmationNumber ? ` · Hotel conf. ${x.hotelConfirmationNumber}` : ''}` };
    if (x.supplier === 'CONTRACT') return { ...common, title: x.hotelName, detail: `${x.cityName} · ${formatTripDate(x.checkIn)} → ${formatTripDate(x.checkOut)} · ${x.roomName} · ${x.board}${x.reference ? ` · Resort conf. ${x.reference}` : ''}` };
    return {
      ...common,
      title: x.product === 'activity' ? x.fromName : x.product === 'rental' ? `Car with driver · ${x.fromName}` : `${x.fromName} → ${x.toName}`,
      detail: `${formatTripDate(x.pickupDate)}${x.pickupTime ? ` ${x.pickupTime}` : ''} · ${x.vehicleName}${x.product === 'rental' ? ` · ${x.toName}` : ''}`,
    };
  });
}
