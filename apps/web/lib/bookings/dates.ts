// Supplier dates and times printed exactly as the supplier sent them (hotel or destination local time).
// Never converted to the browser's or India's zone: "23:59+01:00" is 23:59 at the hotel. Client-safe.
import { formatTripDate } from '@/lib/format';

/** "2026-12-10T23:59:00+01:00" -> "10 DEC 2026, 23:59"; a plain date -> "10 DEC 2026"; anything else as given. */
export function supplierDateTime(s: string | undefined | null): string {
  if (!s) return '';
  const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}))?/.exec(s);
  return m ? `${formatTripDate(m[1]!)}${m[2] ? `, ${m[2]}` : ''}` : s;
}
