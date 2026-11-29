// A booking's overall status and PNR list from its supplier items. Server or client safe.

import type { SupplierItem } from './confirm';

const tag = (h: SupplierItem) => `${h.supplier === 'HOTELBEDS' ? 'HB' : h.supplier === 'UNIFYSTAYS' ? 'US' : 'LM'} ${h.reference}`;

/** Booking.status after an item changed: unchanged (undefined) while anything is pending. */
export function settledStatus(items: SupplierItem[]): 'CONFIRMED' | 'PENDING' | 'CANCELLED' | undefined {
  if (items.some((h) => h.status === 'PENDING')) return undefined;
  const anyConfirmed = items.some((h) => h.status === 'CONFIRMED');
  if (!anyConfirmed) return 'CANCELLED';
  return items.every((h) => h.status === 'CONFIRMED' || h.status === 'CANCELLED') ? 'CONFIRMED' : 'PENDING';
}

export const pnrsOf = (items: SupplierItem[]) => items.filter((h) => h.status === 'CONFIRMED').map(tag).join(', ') || null;
