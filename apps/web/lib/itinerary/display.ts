// Display helpers shared by the trip builder and the customer proposal page.
// The stored visa/insurance descriptions are supplier-style strings
// ("France – Tourist Visa Assistance Only – Visa Fees Directly Payable – …");
// the data stays as-is, these turn it into a plain sentence.

export function visaTitle(country: string): string {
  return `${country} tourist visa`;
}

// Older and imported proposals can lack a description, so these never assume one.
export function visaDetail(description?: string): string {
  const d = (description ?? '').toLowerCase();
  const bits: string[] = [];
  if (d.includes('assistance')) bits.push('application assistance');
  if (d.includes('fees directly payable')) bits.push('visa fee paid separately');
  if (d.includes('single entry')) bits.push('single entry');
  if (!bits.length) return 'Tourist visa';
  const s = bits.join(' · ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function insuranceDetail(description?: string): string {
  const cover = description?.match(/\$\s?([\d,]+)/)?.[1];
  const age = description?.match(/age below (\d+)/i)?.[1];
  const bits: string[] = [];
  if (cover) bits.push(`Medical cover of at least USD ${cover}`);
  if (age) bits.push(`for travellers under ${age}`);
  return bits.length ? bits.join(', ') : 'Travel insurance for the whole trip';
}

/**
 * Split `total` across `parts` in proportion to their weights, in whole paise,
 * so the pieces always add back up to `total` exactly (largest remainder).
 * Used to show a customer the trip's selling price by component without
 * exposing the net cost of each line.
 */
export function allocate(parts: number[], total: number): number[] {
  const sum = parts.reduce((s, x) => s + Math.max(0, x), 0);
  if (sum <= 0 || total <= 0) return parts.map(() => 0);
  const raw = parts.map((x) => (Math.max(0, x) / sum) * total);
  const out = raw.map((x) => Math.floor(x));
  let left = Math.round(total) - out.reduce((s, x) => s + x, 0);
  const order = raw.map((x, i) => [x - Math.floor(x), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) {
    if (left <= 0) break;
    out[i] = out[i]! + 1;
    left -= 1;
  }
  return out;
}

/** Customer wording for a transfer's vehicle class. */
export function vehicleLabel(v?: string): string {
  return v === 'PRIVATE_PREMIUM' ? 'Private Premium' : v === 'PRIVATE' ? 'Private' : v === 'SHARED' ? 'Shared' : '';
}

/** "08 Nov, 23:59": the first moment a cancellation fee applies (hotel local time, as the supplier sent it). */
export function freeUntil(policies?: Array<{ from: string }>): string | null {
  const first = [...(policies ?? [])].sort((a, b) => a.from.localeCompare(b.from))[0];
  const m = first?.from.match(/^\d{4}-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!m) return null;
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m[1]! - 1];
  return `${m[2]} ${mon}, ${m[3]}:${m[4]}`;
}

type StayHotel = { rateKey?: string; room: { name: string }; mealPlan: string; roomOptions?: Array<{ roomName: string; board: string; rateKey?: string; cancellationPolicies?: Array<{ from: string }> }> };

/**
 * Free-cancellation deadline of the rate chosen for a stay, or null when the supplier gave none
 * or it has already passed. Never assume "until check-in": supplier deadlines are usually days earlier.
 */
export function stayFreeUntil(h: StayHotel, now = Date.now()): string | null {
  const o = (h.roomOptions ?? []).find((x) => (h.rateKey && x.rateKey ? x.rateKey === h.rateKey : x.roomName === h.room.name && x.board === h.mealPlan));
  const first = [...(o?.cancellationPolicies ?? [])].sort((a, b) => a.from.localeCompare(b.from))[0];
  if (!first || !(Date.parse(first.from) > now)) return null;
  return freeUntil([first]);
}

/**
 * The day text the customer sees. The builder writes it once (with a private transfer and breakfast);
 * when the agent later picks a shared ride, removes the transfer or picks a room-only rate, the
 * stored sentence would promise something the trip does not include, so it is corrected here.
 */
export function customerDayText(
  d: { type: string; narrative?: string | null; cityName?: string; fromCityName?: string; inclusions?: Array<{ kind: string; transfer?: { vehicle?: string } }> },
  hotel?: { mealPlan?: string } | null,
): string {
  let text = d.narrative ?? '';
  // Older proposals saved builder instructions as the day text.
  if (text.includes('Use morning, afternoon and evening slots')) return `A free day in ${d.cityName ?? 'the city'} to explore at your own pace.`;
  const rides = (d.inclusions ?? []).filter((i) => i.kind === 'transfer').map((i) => i.transfer?.vehicle);
  // A ride with no known class is not claimed to be shared: only all-SHARED rides rewrite the text.
  const hasPrivate = rides.some((v) => v !== 'SHARED');
  if (!hasPrivate && /private transfer|you will be transferred/i.test(text)) {
    if (rides.length) {
      text = text.replace(/private transfer/gi, (m) => (m[0] === 'P' ? 'Shared transfer' : 'shared transfer'));
    } else if (d.type === 'arrival') {
      text = `Arrive in ${d.cityName ?? 'your destination'} and check in at your hotel.`;
    } else if (d.type === 'transit') {
      text = `Travel from ${d.fromCityName ?? 'your last stop'} to ${d.cityName ?? 'your next stop'}.`;
    } else if (d.type === 'departure') {
      text = 'Check out of your hotel in time for your return flight home.';
    } else {
      text = text.replace(/\s*Private transfer included\.?/gi, '');
    }
  }
  const breakfast = /breakfast|half board|full board|all inclusive|bed and breakfast|\bBB\b|\bHB\b|\bFB\b|\bAI\b/i.test(hotel?.mealPlan ?? '');
  if (!breakfast) text = text.replace(/^After breakfast you will/i, 'Today you will').replace(/^After breakfast,?\s*/i, '');
  return text;
}
