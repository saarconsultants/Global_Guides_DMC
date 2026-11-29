# Release defaults for open owner decisions

The owner asked for a finished, release-quality platform and has not answered the questions the audit raised.
Implement these defaults. Every default must be easy to change later: prefer a per-agency setting (Agency
column, edited in Settings) or a platform env var over a hard-coded value, as noted per line. Never invent
legal text, tax rates, prices or supplier promises; where a value is unknown, the feature stays off until
the owner or agency fills it in.

## Platform contacts and flags (env vars, add each to .env.example with a comment)
- PLATFORM_ALERT_EMAIL: inbox for group-quote requests, booking failures/alerts, new-agency sign-ups, error
  alerts. Default when unset: travel@globalguidesdmc.com.
- FLIGHTS_ENABLED (server) and the matching client flag: Flights is OFF unless set to "1". When off, Flights
  is hidden from the menu, home/dashboard promos and marketing; /flights shows a calm "Flights are coming
  back soon" page; sample fares can never be added to a trip. (Tripjack proxy is down.)
- BOOKINGS_ALLOW_TEST_SUPPLIERS: when a supplier adapter points at a sandbox/staging/test host, live booking
  for that supplier is BLOCKED on production (NODE_ENV=production) unless this is "1". When allowed, the
  booking is created in TEST mode: wallet is NOT charged, the record is marked test, the voucher and
  booking screens say "TEST BOOKING - not a real reservation". Locally (dev) test suppliers are allowed and
  marked test the same way.
- Bank-transfer details for wallet top-up come from env (WALLET_BANK_NAME, WALLET_ACCOUNT_NAME,
  WALLET_ACCOUNT_NUMBER, NEXT_PUBLIC_WALLET_IFSC or WALLET_IFSC). If any is missing, hide the bank-transfer
  panel and say "Ask Global Guides for bank details" with the support contacts. Remove any hard-coded number.

## Accounts, sign-up, roles
- Sign-up: the new agency owner must verify their email with the existing 6-digit email code flow before the
  account can be used (Agency/User gets emailVerifiedAt). No manual admin approval by default; add an admin
  toggle on the agency page to suspend. Email PLATFORM_ALERT_EMAIL on every new sign-up.
- Admin "Onboard an agency" must create a usable owner: it sends an invite email (Resend) with a set-password
  link, or shows a one-time invite link if email is off.
- Role matrix (enforce on the server in every action/route, and hide the controls in the UI):
  - AGENCY_OWNER: everything in the agency.
  - OPS: build, save, send, book and cancel trips; see wallet balance and statement; manage leads. Cannot
    change branding, markup, currency, tax/terms settings, team, or top up the wallet.
  - COUNSELLOR: build, save and send trips; manage leads and proposals they created or are assigned to
    (not colleagues'); cannot book or cancel against the wallet (show "Ask your agency owner or ops to
    book"), cannot see the wallet, statement, net cost/margin, team performance of others, or settings
    other than their own password/profile.
  - SUPER_ADMIN "View as agency": look-only. Any mutating action while impersonating is refused with a
    clear message.
- Suspended agency: staff are signed out on next request; its public customer links show a neutral
  "This page is not available" page. Removed staff lose access on next request (re-check the user row
  in the session guard).
- Session length 14 days; fix any comment that says 30.
- Brute force: limit password and code sign-in attempts per email and per IP (DB-backed counter, no new
  service). No CAPTCHA; use a honeypot field plus rate limits on public forms (widget lead form, sign-up,
  public lead API, proposal respond).
- /api/health: public response is up/down only; supplier detail requires a SUPER_ADMIN session or the
  header x-health-key matching env HEALTH_KEY.

## Proposals and customer pages
- Quote validity: per-agency setting quoteValidityDays, default 7. After expiry the customer page shows the
  proposal with "This quote has expired - ask {agency} for a fresh quote" and Accept is disabled (server
  enforced too).
- Revised proposal: the old link redirects to the latest version of the same proposal chain.
- Customer may Accept, Ask for changes, or Decline (optional reason). Agent is notified in-app and by email.
- Sample/indicative prices: allowed in drafts and on proposals, but every sample-priced line is labelled
  "Indicative price" on the customer page and PDF, and such lines can never be booked. Hotel compare-share
  of sample hotels shows the same label.
- Quotes lock the currency and exchange rate used when the proposal was saved/sent.
- Remove the "Powered by Global Guides DMC" line from agency widgets and customer pages (white-label).
- Remove unverifiable claims (e.g. "250k+ properties", "live fares", "wholesale rates on everything",
  fixed reply-time promises, deposit/hold promises) unless the platform really does it. Use neutral copy.
- Markup precedence: destination/season rule > per-product rule > agency default. Per-product rules must
  actually apply. A "whole invoice" rule replaces per-product rules.

## Items the platform cannot fulfil yet
- Travel insurance: remove it from the builder, customer page and PDFs (no insurer). Keep data fields
  tolerant of old saved trips (ignore them, never charge them).
- Visa: show visa information only; no visa fee is charged unless the agency sets visaFeePaise per traveller
  in Settings (default 0 = info only, no price line).
- Flights: while FLIGHTS_ENABLED is off they cannot be added. When on, a flight fare is multiplied by the
  number of adults/children (child fare = adult fare unless the supplier returns child prices) and is
  NOT charged to the wallet at booking: the booking lists it as "To be ticketed by your agency" and
  PLATFORM_ALERT_EMAIL is notified.
- Group tours with demo departures: hide the Group tours page and its menu/card until an admin creates real
  departures (no admin screen needed now: hide it). Ad-hoc group quote requests are saved as a Lead in a
  platform inbox (or as an admin-visible record) AND emailed to PLATFORM_ALERT_EMAIL; the page promises
  only "We'll get back to you".
- FIT holidays card opens Suggested itineraries.

## Money and booking
- Agent pays the actual supplier price at booking when it is lower than the quote; when higher by more than
  the tolerance, ask for confirmation (existing behaviour). Free cancellation refunds everything paid for
  that item.
- Partial failure: when one item of a booking fails, its amount is refunded to the wallet automatically,
  the booking shows which items failed, and PLATFORM_ALERT_EMAIL plus the agent are notified.
- After a full cancellation the proposal goes back to Accepted.
- Platform commission: reporting only for now (label it "Estimated commission"); nothing is deducted.
- Large admin wallet credit (over Rs 5,00,000) needs a second confirmation; every admin wallet adjustment is
  logged with who, when, amount and reason.
- Supplier names (Hotelbeds, Unifystays, Leamigo, Tripjack, RezLive...) are hidden from agents and customers;
  only SUPER_ADMIN screens show them.
- FX: no extra cushion (0%), but make it an env var FX_BUFFER_PCT (default 0).

## Taxes, terms, documents
- Agency settings gain: legalName, gstin, pan, address, supportPhone, emergencyPhone, website,
  termsText, cancellationText, paymentTermsText, gstPct (default 0 = off), tcsPct (default 0 = off),
  showTaxBreakdown. Documents print only the fields that are filled in.
- Default tax wording on proposals/PDFs when gstPct and tcsPct are 0: "Taxes such as GST and TCS are charged
  as applicable under Indian law; your travel consultant will confirm the final amount." Never invent rates.
- GST/TCS lines and a simple tax invoice PDF exist but only appear when the agency has set a GSTIN and a
  non-zero rate.
- Vouchers show the agency phone (or emergencyPhone) as the 24-hour contact, guest names from booking, and
  are available only to signed-in agency staff (customers get them from their agent).
- Flyer price: "From Rs X per person, twin sharing, excluding flights", with the agency's markup applied;
  the wording below the price is an editable template field with that default.

## Notifications (Resend, from EMAIL_FROM with the agency name as display name and agency email as reply-to)
- To agency staff: new website lead; proposal viewed (first view only); proposal accepted / changes
  requested / declined; booking confirmed / failed / cancelled; wallet top-up credited; team invite; lead
  assigned to them; follow-up reminder due (daily digest).
- To customers: only when the agent clicks "Email to customer" (proposal link, booking voucher). Reply-to is
  the agency.
- Every email has a plain-text part, is logged (EmailLog: to, template, status, error), and failure never
  breaks the user action.

## CRM
- Quick "New lead" dialog (name, phone, email, destination, dates, travellers, budget, source, notes,
  assignee) separate from "Build a trip". Lead stages gain "Accepted". Follow-up reminders with a due date
  per lead, shown on the dashboard and in a daily digest email.
- All times shown in India time (Asia/Kolkata) with explicit formatting helpers; dates for trips are
  calendar dates (no timezone shift).

## Out of scope for this release (do not build)
- BOGO cards, expert dashboard, push notifications, special flights, per-agency custom domains, image proxy,
  CAPTCHA, Sentry. Customer online payment via a Razorpay link IS in scope but stays behind the same
  Razorpay keys flag as wallet top-up (off until keys are set).
