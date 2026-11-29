// Friendly display labels for status values stored as UPPER_CASE strings
// (leads, proposals, bookings, supplier items, agencies). The stored value
// never changes; only what agents see does.

/** Banner on every test-supplier booking (screens, voucher, alerts). Client-safe, re-exported by lib/flags. */
export const TEST_BOOKING_LABEL = 'TEST BOOKING - not a real reservation';

/** Lead stages, in pipeline order. The stored value; show it with statusLabel(). */
export const LEAD_STATUSES = ['NEW', 'QUOTED', 'FOLLOWUP', 'ACCEPTED', 'BOOKED', 'LOST'] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];
export const isLeadStatus = (s: string): s is LeadStatus => (LEAD_STATUSES as readonly string[]).includes(s);

/** Pill colour per lead stage. */
export const LEAD_STATUS_VARIANT: Record<string, 'neutral' | 'info' | 'success' | 'warning' | 'danger'> = {
  NEW: 'info', QUOTED: 'neutral', FOLLOWUP: 'warning', ACCEPTED: 'success', BOOKED: 'success', LOST: 'danger',
};

/** Where a lead came from, in plain words. Internal seed markers return null (never shown). */
const LEAD_SOURCE_LABELS: Record<string, string> = {
  manual: 'added by hand', builder: 'trip builder', widget: 'website form', 'adhoc-group': 'group request',
  group_request: 'group request', phone: 'phone call', whatsapp: 'WhatsApp', email: 'email', walk_in: 'walk-in',
  referral: 'referral', social: 'social media', other: 'other',
};
export function leadSourceLabel(source: string | null | undefined): string | null {
  if (!source || source === 'demo-seed') return null;
  return LEAD_SOURCE_LABELS[source] ?? statusLabel(source).toLowerCase();
}
/** Sources an agent can pick when adding a lead by hand. */
export const MANUAL_LEAD_SOURCES = ['phone', 'whatsapp', 'email', 'walk_in', 'referral', 'social', 'other'] as const;

const STATUS_LABELS: Record<string, string> = {
  // Leads
  NEW: 'New',
  QUOTED: 'Quoted',
  FOLLOWUP: 'Follow-up',
  BOOKED: 'Booked',
  LOST: 'Lost',
  // Proposals
  DRAFT: 'Draft',
  SENT: 'Sent',
  VIEWED: 'Viewed',
  ACCEPTED: 'Accepted',
  DECLINED: 'Declined',
  SUPERSEDED: 'Replaced by newer version',
  // Bookings / supplier items
  PENDING: 'Pending',
  CONFIRMED: 'Confirmed',
  CANCELLED: 'Cancelled',
  FAILED: 'Failed',
  // Agencies
  ACTIVE: 'Active',
  SUSPENDED: 'Suspended',
  // Templates
  PUBLISHED: 'Published',
  // Bug reports (admin)
  OPEN: 'Open',
  TRIAGED: 'Triaged',
  IN_PROGRESS: 'In progress',
  FIXED: 'Fixed',
  WONTFIX: "Won't fix",
  DUPLICATE: 'Duplicate',
};

/** "FOLLOWUP" → "Follow-up". Unknown values fall back to sentence case. */
export function statusLabel(status: string | null | undefined): string {
  if (!status) return '';
  const known = STATUS_LABELS[status.toUpperCase()];
  if (known) return known;
  const words = status.replace(/[_-]+/g, ' ').trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const ROLE_LABELS: Record<string, string> = {
  AGENCY_OWNER: 'Owner',
  COUNSELLOR: 'Counsellor',
  OPS: 'Ops',
  SUPER_ADMIN: 'Platform admin',
};

/** "AGENCY_OWNER" → "Owner". */
export function roleLabel(role: string | null | undefined): string {
  if (!role) return '';
  return ROLE_LABELS[role.toUpperCase()] ?? statusLabel(role);
}

const REGION_LABELS: Record<string, string> = {
  EUROPE: 'Europe', SE_ASIA: 'South-East Asia', MIDDLE_EAST: 'Middle East', INDIAN_SUB: 'Indian subcontinent',
  OCEANIA: 'Oceania', AFRICA: 'Africa', AMERICAS: 'Americas', EAST_ASIA: 'East Asia',
};

/** "SE_ASIA" → "South-East Asia" (template regions). */
export function regionLabel(region: string | null | undefined): string {
  return region ? REGION_LABELS[region.toUpperCase()] ?? statusLabel(region) : '';
}

const SUPPLIER_NAMES = /\b(?:Hotelbeds(?: \(HBX Group\))?|HBX(?: Group)?|Unify ?stays|Leamigo|Tripjack|RezLive)(?![a-z])/gi;

/** Supplier error text is shown to agents, but supplier names never are (DECISIONS): "Leamigo did not
 *  respond in time." → "The supplier did not respond in time." Use on every supplier message an agent sees. */
export function hideSupplierNames(message: string): string {
  const s = message.replace(SUPPLIER_NAMES, 'the supplier');
  return s.charAt(0).toUpperCase() + s.slice(1);
}
