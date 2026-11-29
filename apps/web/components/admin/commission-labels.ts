// Plain-English labels for commission-rule values. Stored values never change.

export const PRODUCT_TYPES = [
  { value: 'FLIGHT', label: 'Flights' },
  { value: 'HOTEL', label: 'Hotels' },
  { value: 'TRANSFER', label: 'Transfers' },
  { value: 'ACTIVITY', label: 'Activities' },
  { value: 'VISA', label: 'Visa' },
  { value: 'INVOICE_TOTAL', label: 'Whole invoice' },
];

export const APPLIES_TO = [
  { value: 'NET', label: 'Net cost' },
  { value: 'MARKUP', label: 'Agency markup' },
  { value: 'TOTAL', label: 'Selling price' },
];

export function productLabel(v: string): string {
  // Insurance is no longer offered, but old rules and entries still name it.
  return PRODUCT_TYPES.find((p) => p.value === v)?.label ?? (v === 'INSURANCE' ? 'Insurance' : v);
}
export function appliesToLabel(v: string): string {
  return APPLIES_TO.find((p) => p.value === v)?.label ?? v;
}
