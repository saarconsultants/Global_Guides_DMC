# Release foundation (read first)

Shared helpers and the full schema for the release streams. `prisma/schema.prisma` is frozen for streams:
every column below already exists. Imports use the `@/` alias (= `apps/web/`). Self-checks:
`cd apps/web && ../../node_modules/.bin/tsx lib/foundation.check.ts` (needs local DB) and
`../../node_modules/.bin/tsx lib/itinerary/price.check.ts`.

## Auth: `@/lib/auth/ctx` (changed) and `@/lib/auth/permissions` (new)

- `getActor()` now reads as signed out (null) when the user row is gone, the user has no agency or its agency
  is `SUSPENDED` (SUPER_ADMIN exempt), or `session.sv !== User.sessionVersion`. `actor.agency.status` is available.
- Session length is 14 days (`session-options.ts`). Where a session starts, set `s.sv = user.sessionVersion`
  (done in `startSession` and `signupAgencyAction` in `app/actions/auth.ts`; a missing `sv` reads as 0).
  To sign out other devices: `update({ data: { sessionVersion: { increment: 1 } } })`, then set the
  current session's `s.sv` to the new value and `await s.save()`.

```ts
import { can, checkPermission, requirePermission, routePermission, assertCanWrite, leadScope, proposalScope, LOOK_ONLY, PermissionError, type Action } from '@/lib/auth/permissions';
can(role, action): boolean                      // pure; pass role to client components to hide controls
denyReason(actor, action): string | null        // includes the look-only rule
checkPermission(action): Promise<{ ok: true; actor } | { ok: false; error; status: 401 | 403 }>  // server actions returning { ok, error }
requirePermission(action): Promise<actor>       // pages/lib: redirects when signed out, throws PermissionError (safe message)
routePermission(action): Promise<actor | NextResponse>   // route handlers: 401/403 JSON { ok:false, error }
assertCanWrite(actor)                           // writes not in the matrix: throws LOOK_ONLY while impersonating
leadScope(actor) / proposalScope(actor)         // Prisma where fragments: {} for owner/ops, own rows for counsellor
```
Example: `const a = await routePermission('booking.create'); if (a instanceof Response) return a;`
Server actions: thrown messages are hidden in production, so prefer `checkPermission` and return `{ ok: false, error }`.

| Action | Owner | Ops | Counsellor | write (refused while SUPER_ADMIN views as agency) |
|---|---|---|---|---|
| trip.build (build/save/copy/revise/send) | yes | yes | yes | yes |
| booking.create, booking.cancel | yes | yes | no ("Ask your agency owner or ops to book.") | yes |
| wallet.view (balance, statement) | yes | yes | no | no |
| wallet.topup, settings.branding, settings.markup, settings.currency, settings.tax, team.manage | yes | no | no | yes |
| lead.manage | yes | yes | own (use leadScope) | yes |
| lead.view (read only, e.g. CSV export) | yes | yes | own (use leadScope) | no |
| lead.viewAll, proposal.viewAll, cost.view, performance.viewAll | yes | yes | no | no |
| profile.edit (own name/password) | yes | yes | yes | yes |

SUPER_ADMIN passes every `can()`. Already wired: `saveProposal`, `updateProposal`, `duplicateProposal`,
`reviseProposal` in `lib/db/proposals.ts` use `requirePermission('trip.build')`. Everything else is for the streams.
Counsellor "own" lead = `createdById`, `assigneeId`, or owner of one of its proposals.
Without cost.view, every price that leaves the server must already be at the customer level: pass trips and search
results through `counsellorSellPcts()` + `lib/itinerary/sell-view` (trips get `sellLevel: true`, and saving lowers them back).

## Flags: `@/lib/flags` (server-only; pass values to client components as props)

```ts
flightsEnabled(): boolean                 // FLIGHTS_ENABLED or NEXT_PUBLIC_FLIGHTS_ENABLED === '1'
supplierIsTest(s: 'HOTELBEDS'|'UNIFYSTAYS'|'LEAMIGO'|'TRIPJACK'): boolean   // from the adapter base URL host
supplierBookingMode(s): 'LIVE' | 'TEST' | 'BLOCKED'
testBookingsAllowed(): boolean            // dev always; production only with BOOKINGS_ALLOW_TEST_SUPPLIERS=1
TEST_BOOKING_LABEL                        // "TEST BOOKING - not a real reservation" (lives in @/lib/labels, client-safe)
platformAlertEmail(): string              // PLATFORM_ALERT_EMAIL or travel@globalguidesdmc.com
fxBufferPct(): number                     // FX_BUFFER_PCT, default 0, clamped 0..20
razorpayEnabled(): boolean                // same keys check as wallet top-up
walletBankDetails(): { bankName, accountName, accountNumber, ifsc } | null   // null = hide the bank panel
appUrl(): string                          // NEXT_PUBLIC_APP_URL or https://app.globalguidesdmc.com
```
Client-only code with no server parent may read `process.env.NEXT_PUBLIC_FLIGHTS_ENABLED === '1'`.

**Test bookings**: before the wallet transaction in `confirmProposalBooking`, if any live item's
`supplierBookingMode()` is `BLOCKED` refuse; if `TEST`, create the booking with `isTest: true` and skip the
debit and DEBIT WalletTxn entirely (do not pass a 0 debit through the "no valid price" check).

## Rate limits: `@/lib/rate-limit`

```ts
hit(key: string, limit: number, windowSec: number): Promise<{ ok: boolean; count: number; retryAfterSec: number }>
resetHits(key: string): Promise<void>
clientIp(reqOrHeaders): string            // first x-forwarded-for, else x-real-ip, else 'unknown'
```
Example: `if (!(await hit(\`login:ip:${clientIp(await headers())}\`, 20, 900)).ok) return { ok: false, error: 'Too many tries. Wait 15 minutes.' };`
`windowSec` at most 86400 (rows older than 2 days are cleaned up). Keys: `<what>:<by>:<value>`, e.g. `login:email:x`, `login:ip:x`, `lead:ip:x`, `respond:token:x`, `ai:agency:x`.

## Email: `@/lib/email/notify` (and `sendEmail` in `@/lib/email/resend` now takes `fromName`, `replyTo`, `attachments`, `to: string | string[]`)

```ts
sendNotification({ template, to, data, agency?, replyTo?, attachments? }): Promise<{ status: 'SENT'|'FAILED'|'SKIPPED' }>
notifyStaff({ agencyId, userId?, template, data }): Promise<void>   // userId's email, else all AGENCY_OWNERs; skips emailNotifications=false
notifyPlatform(subject, text): Promise<void>                       // to platformAlertEmail()
```
Never throws; writes `EmailLog`; SKIPPED when Resend is off. From = EMAIL_FROM with the agency name; Reply-To =
agency supportEmail/email. `href` in data may be a path ("/leads/abc") or full URL. Templates (data is typed):
`lead_new, proposal_viewed, proposal_accepted, proposal_changes_requested, proposal_declined, booking_confirmed,
booking_failed, booking_cancelled, wallet_credited, team_invite, lead_assigned, followup_digest, password_changed,
proposal_to_customer, voucher_to_customer` (attach the PDF as `{ filename, content: base64 }`).
Example: `await notifyStaff({ agencyId, userId: lead.assigneeId, template: 'lead_assigned', data: { customerName, href: \`/leads/${lead.id}\` } });`
The sign-in code email in `app/actions/auth.ts` is unchanged.

## Price: `@/lib/itinerary/price` (pure; browser + server)

```ts
validateItineraryPrices(it): void          // throws ItineraryPriceError (friendly) on negative/fractional/NaN/unsafe line
itineraryNetPaise(it, { visaFeePaise? }): number   // supplier-net total: stays+transfers+activities+flights+visa; insurance never
itineraryPriceBreakdown(it, opts): { stays, transfers, activities, flights, visa, total, wallet }
itineraryWalletPaise(it): number           // stays+transfers+activities (what the wallet pays)
walletDebitPaise({ it, storedNetPaise, visaFeePaise, quotes }): bigint      // the booking debit (see below)
travellerCount(it): number
```
- Server passes `visaFeePaise: agency.visaFeePaise` (fee x travellers x included visas; 0 = no visa price).
  The browser store omits it and adds visa line prices, so set line `pricePaise` = fee x travellers if you show it.
- `FlightLeg.totalPaise` must be the whole party's fare. Flights are quoted, never wallet-charged.
- `priceProposal` (lib/db/proposals.ts) now ignores `it.pricePaise` and uses `itineraryNetPaise` after validation.
- `confirmProposalBooking` debits `walletDebitPaise(...)`: larger of (stored net minus flights/visa/insurance) and
  the recomputed wallet part, plus accepted rises, never below the live quotes' total; refuses `< 0`, or `0` with live
  items. Sets `Booking.bookedById` and `WalletTxn.createdById/bookingId`. Use the same helper in `/api/bookings/prepare`
  so the screen shows the real charge.

## Formatting: `@/lib/format` (client-safe)

```ts
formatDateIST(d): string        // "05 SEP 2026" (India date of an instant)
formatDateTimeIST(d): string    // "05 SEP 2026, 3:07 PM"
formatTripDate(d): string       // calendar date, no TZ shift: "2026-12-10" or a DB date -> "10 DEC 2026"
todayIST(): string              // "YYYY-MM-DD" in India (date-input defaults/minimums)
hourIST(): number               // for greetings
formatInr(paise): string        // "₹1,14,550" (same as utils formatINR)
```

## Money records

- `claimOnce(tx, key): Promise<boolean>` from `@/lib/db/idempotency`: call inside the refund/credit transaction;
  false = already done, write nothing. Keys: `refund:<bookingId>:<supplier>:<reference>`, `topup:<orderId>`, `custpay:<orderId>`.
  (A separate table, because a new unique column would make the build's `prisma db push` fail.)
- `adminAudit(actor, { action, agencyId?, amountPaise?, reason?, meta? }, tx?)` from `@/lib/db/audit`.

## Schema additions (all additive, defaults or nullable)

- **Agency**: legalName, gstin, pan, address, stateCode, emergencyPhone, website, termsText, cancellationText,
  paymentTermsText (String?); gstPct Float 0, gstBasis "TOTAL"|"MARKUP", tcsPct Float 0, showTaxBreakdown false,
  invoicePrefix String?, invoiceSeq Int 0 (last number issued), quoteValidityDays Int 7, visaFeePaise BigInt 0.
  (supportPhone already existed.)
- **User**: emailVerifiedAt DateTime? **default now()** (existing rows count as verified; self sign-up must create
  with `emailVerifiedAt: null` and set it after the code check), sessionVersion Int 0, emailNotifications Boolean true,
  assignedLeads relation.
- **Lead**: createdById, assigneeId (relation `assignee`, SetNull), followUpAt, lostReason, adults, children,
  budgetPaise BigInt?, billingName, customerGstin, customerPan, billingAddress. Status values (string):
  NEW | QUOTED | FOLLOWUP | ACCEPTED | BOOKED | LOST. source adds `group_request` (platform inbox: query by source).
  Indexes [agencyId, followUpAt], [agencyId, assigneeId], [source, createdAt]. `saveProposal` sets createdById.
- **Proposal**: fxRate Float? (INR->currency locked at save; null = INR/legacy, use live rate), gstPaise, tcsPaise
  (BigInt 0, included in pricePaise), taxJson, paidPaise BigInt 0, depositPaise BigInt?, firstViewedAt, sentAt,
  declinedAt, declineReason, changesRequestedAt, validUntil (null = legacy: createdAt + quoteValidityDays),
  supersededById (set by `reviseProposal`; old link follows it). Indexes [agencyId, ownerUserId], [revisedFromId].
  `currency` is the locked display currency.
- **Booking**: isTest false, bookedById, refundedPaise BigInt 0 (never above paidPaise), guestsJson, contactJson,
  updatedAt. Per-item status/refund stays in supplierJson items. Indexes [proposalId], [status, bookedAt].
- **WalletTxn**: createdById, bookingId (+index). **WalletTopup**: createdById; status adds REFUNDED | DISPUTED.
- **HotelShare**: viewedAt. **ItineraryTemplate**: priceNote (default "per person, twin sharing, excluding flights").
- **Notification**: index [agencyId, createdAt]; kinds add PROPOSAL_CHANGES_REQUESTED, PROPOSAL_PAID, LEAD_ASSIGNED,
  BOOKING_FAILED, BOOKING_CANCELLED, WALLET_CREDITED. **CommissionEntry**: index [proposalId].
- New models: **CustomerPayment** (orderId @id, proposalId, agencyId, amountPaise, status CREATED|PAID|FAILED|REFUNDED|DISPUTED,
  paymentId @unique, paidAt), **Invoice** (agencyId, proposalId, bookingId?, number unique per agency, taxablePaise,
  gstPaise, tcsPaise, totalPaise, snapshotJson), **RateLimit**, **EmailLog** (to, template, subject, status, error,
  agencyId), **AdminAuditLog** (actorId, actorEmail, agencyId, action, amountPaise, reason, meta), **IdempotencyKey**.

## Env vars (in the root `.env.example`; apps/web/.env.example was removed)
PLATFORM_ALERT_EMAIL, FLIGHTS_ENABLED + NEXT_PUBLIC_FLIGHTS_ENABLED, BOOKINGS_ALLOW_TEST_SUPPLIERS, FX_BUFFER_PCT,
WALLET_BANK_NAME, WALLET_ACCOUNT_NAME, WALLET_ACCOUNT_NUMBER, WALLET_IFSC, HEALTH_KEY, CRON_SECRET, NEXT_PUBLIC_APP_URL.

## Tax: `@/lib/tax` (pure; browser + server)
- `computeTax({gstPct, gstBasis, tcsPct}, {sellPaise, netPaise, overseas}) -> {gstPaise, gstBasePaise, tcsPaise, totalPaise}`.
  Pass the Agency row's fields. TCS only when `overseas` (any destination outside India). 0% = line off.
- `taxIsOn(settings)`; `DEFAULT_TAX_NOTE` (wording to show when rates are not set; never invent a rate).

## Shared display helpers (one copy each; import, never re-implement)

```ts
// @/lib/labels (client-safe)
TEST_BOOKING_LABEL; statusLabel(); leadSourceLabel(); regionLabel()
hideSupplierNames(msg)        // every supplier error text an agent sees: "Leamigo timed out" → "The supplier timed out"
// @/lib/itinerary/display (client-safe)
INDICATIVE_LABEL; isIndicativeHotel/Transfer/Activity()   // builder, customer page and PDFs label sample prices alike
vehicleLabel(); freeUntil(); stayFreeUntil(); perHead(); customerDayText()
// @/lib/color (client-safe): luminance(), contrastRatio(), onColor(), isLightColor(), INK
// @/lib/db/proposals: proposalValidUntil(p, days) is the one quote-expiry rule (pages, PDF, emails)
// @/lib/cron: cronAuthorised(req) first thing in every /api/cron/* route (proxy lets them through unsigned)
```

