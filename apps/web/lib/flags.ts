// Platform switches and contacts (DECISIONS.md "Platform contacts and flags"). SERVER-ONLY: it reads
// supplier config. Client components get a flag as a prop from their server component
// (e.g. <Nav flightsOn={flightsEnabled()} />). The only client-readable flag is
// NEXT_PUBLIC_FLIGHTS_ENABLED (inlined at build), for code with no server parent.

import { baseUrl as hotelbedsBase } from '@gg/hotelbeds';
import { baseUrl as leamigoBase } from '@gg/leamigo';
import { baseUrl as unifyBase } from '@gg/unifystays';
import { baseUrl as tripjackBase } from '@gg/tripjack';
import { isEnabled as razorpayKeysSet } from '@/lib/payments/razorpay';

export type Supplier = 'HOTELBEDS' | 'UNIFYSTAYS' | 'LEAMIGO' | 'TRIPJACK';

/** Flights are OFF unless FLIGHTS_ENABLED (or NEXT_PUBLIC_FLIGHTS_ENABLED) is "1". Set both to the same value. */
export function flightsEnabled(): boolean {
  return process.env.FLIGHTS_ENABLED === '1' || process.env.NEXT_PUBLIC_FLIGHTS_ENABLED === '1';
}

const TEST_HOST = /sandbox|staging|test|uat|(^|[.-])(dev|qa|stage)([.-]|$)/i;

/** True when a host name looks like a supplier test system (sandbox/staging/test/uat/dev/qa). */
export function isTestHost(url: string): boolean {
  try { return TEST_HOST.test(new URL(url).hostname); } catch { return true; }   // unreadable URL: treat as test, the safe side
}

/** True when this supplier's adapter points at a sandbox/staging/test host. Reads each adapter's own
 *  baseUrl() (same env var, same default, empty value = default), so it can't drift from where calls go.
 *  Tripjack in proxy mode: the URL is the proxy's, so this can't see the host behind it (no flight
 *  booking exists, so nothing is booked on that basis). */
export function supplierIsTest(supplier: Supplier): boolean {
  const url = { HOTELBEDS: hotelbedsBase, UNIFYSTAYS: unifyBase, LEAMIGO: leamigoBase, TRIPJACK: tripjackBase }[supplier]();
  return isTestHost(url);
}

/**
 * How a live booking with this supplier may go ahead:
 * - 'LIVE'    real host: book and charge the wallet as normal.
 * - 'TEST'    test host, allowed: book, but Booking.isTest = true, no wallet charge, documents say TEST BOOKING.
 * - 'BLOCKED' test host on production without BOOKINGS_ALLOW_TEST_SUPPLIERS=1: refuse the booking.
 */
export function supplierBookingMode(supplier: Supplier): 'LIVE' | 'TEST' | 'BLOCKED' {
  if (!supplierIsTest(supplier)) return 'LIVE';
  return testBookingsAllowed() ? 'TEST' : 'BLOCKED';
}

/** Test-supplier bookings are allowed in dev always, and on production only with BOOKINGS_ALLOW_TEST_SUPPLIERS=1. */
export function testBookingsAllowed(): boolean {
  return process.env.NODE_ENV !== 'production' || process.env.BOOKINGS_ALLOW_TEST_SUPPLIERS === '1';
}

export const TEST_BOOKING_LABEL = 'TEST BOOKING - not a real reservation';

/** Inbox for group-quote requests, booking failures, new sign-ups and error alerts. */
export function platformAlertEmail(): string {
  return process.env.PLATFORM_ALERT_EMAIL?.trim() || 'travel@globalguidesdmc.com';
}

/** Extra FX cushion in percent added to supplier conversions (FX_BUFFER_PCT, default 0, clamped 0..20). */
export function fxBufferPct(): number {
  const n = Number(process.env.FX_BUFFER_PCT ?? 0);
  return Number.isFinite(n) ? Math.min(20, Math.max(0, n)) : 0;
}

/** Online payments (wallet top-up and customer payment links): on only when the Razorpay keys are set. */
export function razorpayEnabled(): boolean {
  return razorpayKeysSet();
}

/** Bank-transfer details for wallet top-up, or null when any is missing (then hide the panel and say
 *  "Ask Global Guides for bank details" with the support contacts). */
export function walletBankDetails(): { bankName: string; accountName: string; accountNumber: string; ifsc: string } | null {
  const bankName = process.env.WALLET_BANK_NAME?.trim();
  const accountName = process.env.WALLET_ACCOUNT_NAME?.trim();
  const accountNumber = process.env.WALLET_ACCOUNT_NUMBER?.trim();
  const ifsc = (process.env.WALLET_IFSC || process.env.NEXT_PUBLIC_WALLET_IFSC)?.trim();
  return bankName && accountName && accountNumber && ifsc ? { bankName, accountName, accountNumber, ifsc } : null;
}

/** Public base URL of the app for links in emails (no trailing slash). */
export function appUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL?.trim() || 'https://app.globalguidesdmc.com').replace(/\/+$/, '');
}
