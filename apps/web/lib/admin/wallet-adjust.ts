// Admin wallet adjustments (credit, refund, correction debit). Pure: used by the admin form in the
// browser and re-checked by the server action, so both apply the same rules.

export type WalletAdjustType = 'CREDIT' | 'REFUND' | 'DEBIT';
export const WALLET_ADJUST_TYPES: Array<{ value: WalletAdjustType; label: string }> = [
  { value: 'CREDIT', label: 'Credit: money received' },
  { value: 'REFUND', label: 'Refund to the agency' },
  { value: 'DEBIT', label: 'Debit: correct a mistake' },
];

/** Above this a second confirmation is required (DECISIONS: Rs 5,00,000). */
export const LARGE_ADJUST_PAISE = 5_00_000_00n;
/** Hard cap for one entry: Rs 1 crore. */
export const MAX_ADJUST_PAISE = 1_00_00_000_00n;

/**
 * "5000", "5,000", "₹ 5,00,000", "1250.50" -> paise. Null for anything else (letters, negatives,
 * more than 2 decimals, zero). Indian and western comma grouping are both accepted.
 */
export function parseRupeesToPaise(raw: string): bigint | null {
  const s = String(raw ?? '').replace(/[₹,\s]/g, '').replace(/^rs\.?/i, '');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [whole, frac = ''] = s.split('.');
  const paise = BigInt(whole!) * 100n + BigInt((frac + '00').slice(0, 2));
  return paise > 0n ? paise : null;
}

/** "₹5,00,000" or "₹1,250.50": exact, Indian grouping, paise only when there are any. */
export function formatRupeesExact(paise: bigint): string {
  const sign = paise < 0n ? '-' : '';
  const abs = paise < 0n ? -paise : paise;
  const rupees = (abs / 100n).toString().replace(/(\d)(?=(\d\d)+\d$)/g, '$1,');
  const p = abs % 100n;
  return `${sign}₹${rupees}${p ? `.${p.toString().padStart(2, '0')}` : ''}`;
}

export type WalletAdjustCheck =
  | { ok: true; type: WalletAdjustType; paise: bigint; delta: bigint; note: string; large: boolean }
  | { ok: false; error: string; needsSecondConfirm?: boolean };

export function checkWalletAdjust(input: { type: string; amount: string; note: string; confirmLarge?: boolean }): WalletAdjustCheck {
  const type = input.type as WalletAdjustType;
  if (!WALLET_ADJUST_TYPES.some((t) => t.value === type)) return { ok: false, error: 'Choose what kind of entry this is.' };
  const paise = parseRupeesToPaise(input.amount);
  if (paise == null) return { ok: false, error: 'Enter an amount in rupees, for example 5000 or 5,000.' };
  if (paise > MAX_ADJUST_PAISE) return { ok: false, error: 'That is more than ₹1,00,00,000 in one entry. Check the amount, or split it.' };
  const note = String(input.note ?? '').trim();
  if (note.length < 3) return { ok: false, error: 'Add a reason or bank reference so the entry can be traced later.' };
  const large = paise > LARGE_ADJUST_PAISE;
  if (large && !input.confirmLarge) return { ok: false, error: 'Amounts above ₹5,00,000 need a second confirmation.', needsSecondConfirm: true };
  return { ok: true, type, paise, delta: type === 'DEBIT' ? -paise : paise, note: note.slice(0, 500), large };
}
