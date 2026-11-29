# Global Guides — Running the live site

Plain-English guide to the live platform at **https://app.globalguidesdmc.com**: where it runs, what to
set, what happens on every deploy, and the checks to do before and after a release.
For working on the code on your own computer, see [SETUP.md](./SETUP.md).

---

## 1. Where it runs

| Piece | Service | Notes |
|---|---|---|
| Website and server code | **Vercel**, project `global-guides-dmc-web` | Builds from the GitHub `main` branch. Settings come from `vercel.json` in the repo root. |
| Database | **Neon** Postgres, Singapore (ap-southeast-1) | Use the **Pooled connection** string. |
| Email | **Resend**, domain `globalguidesdmc.com` | Sign-in codes, invites, staff alerts, emails to customers. |
| Hotels | **Unify Stays** | Keys are per environment (sandbox key = sandbox host only). |
| Transfers, car with driver, activities | **Leamigo** | |
| Flights | **Tripjack** via the fixed-IP proxy in `services/tripjack-proxy` | Hidden until `FLIGHTS_ENABLED=1`. |
| AI trip planner | **OpenRouter** | |
| Online payments | **Razorpay** | Off until the keys are set. |

**Region.** `vercel.json` runs the server code in **sin1 (Singapore)**, next to the Neon database. Every page
and save talks to the database many times in a row, so being in the same region matters more than being
close to the visitor. Check after a deploy: open `https://app.globalguidesdmc.com/api/health` twice while
signed in as platform admin (or send the `x-health-key` header); the second answer's `dbLatencyMs` should
be under about 10. If it is not (for example the database was moved
to another region), change `"regions"` in `vercel.json` to the Vercel region nearest the database
(`bom1` = Mumbai) and redeploy.

---

## 2. Settings (Vercel → Project → Settings → Environment Variables)

Every name, with what it does and what happens when it is empty, is in [`.env.example`](./.env.example).
The ones that matter for this release:

| Name | Needed? | What it does |
|---|---|---|
| `DATABASE_URL` | Required | Neon pooled connection string. |
| `SESSION_PASSWORD` | Required | Encrypts the sign-in cookie (`openssl rand -base64 48`). Changing it signs everyone out. |
| `NEXT_PUBLIC_APP_URL` | Recommended | `https://app.globalguidesdmc.com`, used in email and share links. |
| `RESEND_API_KEY`, `EMAIL_FROM` | Required for email | Without the key nothing is emailed and code sign-in is off. |
| `PLATFORM_ALERT_EMAIL` | Recommended | Where group-quote requests, booking failures, new sign-ups and alerts go. Default `travel@globalguidesdmc.com`. |
| `CRON_SECRET` | Required for the daily jobs | Vercel sends it to the scheduled job (see section 4). Any long random string. |
| `HEALTH_KEY` | Optional | Lets you see supplier detail on `/api/health` by sending the header `x-health-key`. Without it the public answer is just up or down. |
| `UNIFYSTAYS_API_KEY` (+ `UNIFYSTAYS_BASE_URL` for production) | For hotels | |
| `LEAMIGO_API_KEY`, `LEAMIGO_BASE_URL` | For transfers and activities | Empty base URL = Leamigo's test server. |
| `OPENROUTER_API_KEY` | For the AI planner | |
| `NEXT_PUBLIC_RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | For online payments | All three, plus the webhook in the Razorpay dashboard. |
| `WALLET_BANK_NAME`, `WALLET_ACCOUNT_NAME`, `WALLET_ACCOUNT_NUMBER`, `WALLET_IFSC` | For bank-transfer top-up | If any is empty, agents are told to ask Global Guides for bank details instead. |
| `FLIGHTS_ENABLED`, `NEXT_PUBLIC_FLIGHTS_ENABLED` | Leave empty | Flights stay hidden until both are `1` and the Tripjack proxy is running again. |
| `BOOKINGS_ALLOW_TEST_SUPPLIERS` | Leave empty on live | When a supplier key points at a sandbox/test system, live booking with it is blocked. With `1`, such bookings go through as **TEST BOOKING** (wallet not charged). |
| `FX_BUFFER_PCT` | Optional | Extra percent on currency conversion. Default 0. |

After changing any setting: Vercel → Deployments → latest → **Redeploy** (settings are read at build and start).
`NEXT_PUBLIC_*` values are baked into the pages at build time, so they always need a redeploy.

---

## 3. What happens on every deploy

A push to `main` starts a build on Vercel (`npm run build` in `apps/web`):

1. `prisma generate` prepares the database client.
2. `node prisma/safe-push.mjs` brings the live database up to `prisma/schema.prisma`, **only with additive
   changes** (new tables, new columns with a default or allowing empty, new indexes):
   - It first asks Prisma for the exact SQL it would run (read-only).
   - If anything could delete data (drop a table or column, change a column's type, rename), the build
     **stops before touching the database** and prints the statements. The live site keeps running the
     previous version. To go ahead, make the change additive, or take a Neon backup (branch) and apply it
     by hand.
   - Otherwise it runs `prisma db push` without `--accept-data-loss`, so Prisma itself also refuses data loss.
   - **Preview deployments** (any branch other than `main`) never change the database.
   - To see what the next deploy would change, run `npm run db:check-push` in `apps/web` with
     `DATABASE_URL` pointing at the database (read-only, changes nothing).
3. `next build` compiles the site.

Note: the database change happens before `next build`. If the compile then fails, the old site keeps
running against the already-extended database. Because changes are additive only, the old code simply
ignores the new columns.

**Function size.** Vercel's free plan has 10 GB of function storage. `next.config.mjs` leaves out database
engines the app never loads (about 58 MB per function), and the Anthropic SDK, react-hook-form and
@hookform/resolvers packages were removed. If storage fills up again: Vercel → Settings → Deployment
Retention, keep fewer old deployments.

---

## 4. Scheduled jobs

`vercel.json` runs two jobs every day: at **08:00 India time** (02:30 UTC)
`/api/cron/daily-digest` emails each agent their follow-ups due today, and at **09:00 India time** (03:30 UTC)
`/api/public/cron/bookings` settles pending Unify Stays hotel bookings nobody has checked (Hotelbeds and
Leamigo items that never got an answer are settled by staff in Admin › Bookings).
Vercel sends `Authorization: Bearer <CRON_SECRET>`; without `CRON_SECRET` set both jobs refuse to run. On the free (Hobby) plan Vercel may run it any time within that hour, and only
daily schedules are allowed.

---

## 5. Who can do what

| | Agency owner | Ops | Counsellor | Platform admin "View as agency" |
|---|---|---|---|---|
| Build, save, send trips | yes | yes | yes | look only |
| Book and cancel (wallet) | yes | yes | no ("Ask your agency owner or ops to book") | look only |
| Wallet balance and statement | yes | yes | no | look only |
| Leads and proposals | all | all | own and assigned | look only |
| Net cost, margin, team performance | yes | yes | no | look only |
| Branding, markup, currency, tax and terms, team, wallet top-up | yes | no | no | look only |
| Own name and password | yes | yes | yes | — |

The platform admin (`SUPER_ADMIN`) runs `/admin`. Every admin change (wallet credit, status, markup, credit
limit, commission rules, templates, View as agency) is recorded and shown on the agency's admin page under
**Admin activity**. A suspended agency's staff are signed out on their next click and its customer links
show "This page is not available".

---

## 6. Before you release (one-time checks)

The code repository is public, and older versions of the starter script contained fixed passwords. Do these
on the live site:

- [ ] Sign in as the platform admin → **Change password** (left menu) → set a new strong password.
- [ ] Make sure the platform admin's sign-in email is a mailbox you actually receive (sign-in codes go
      there). The starter script used `admin@globalguides.com`, which is not the company's domain
      (`globalguidesdmc.com`). If the live admin uses it, change that one user's email in Neon
      (SQL Editor: `UPDATE "User" SET email = 'you@globalguidesdmc.com' WHERE role = 'SUPER_ADMIN' AND email = 'admin@globalguides.com';`).
- [ ] If the live database has the demo user `demo@wandermark.in`, delete it or give it a new password.
      Do the same for any other starter account you did not create yourself.
- [ ] Decide whether the GitHub repository should be private. (Making it private now does not remove old
      copies, so the password change above is the real fix.)
- [ ] Admin → Templates: check every template's **Starting price**. The local starter data had "Best of
      Western Europe · 7N" at Rs 15,50,000 instead of about Rs 1,55,000; if the live template shows the
      larger figure, correct it there.
- [ ] Add the new settings from section 2 (`PLATFORM_ALERT_EMAIL`, `CRON_SECRET`, `HEALTH_KEY`, the
      `WALLET_*` bank details) and redeploy.
- [ ] Wallet: a lawyer or CA should confirm how the prepaid wallet and credit limit are described to
      agencies (prepaid credit for bookings, how unused balance is returned). Until then the app shows no
      wallet terms.

---

## 7. After each release

| Check | How |
|---|---|
| Site is up | `/api/health` answers `"ok": true`. |
| Database is close | `dbLatencyMs` under about 10 on the second request (signed in as platform admin, or with `x-health-key`). |
| Suppliers | `/api/health?check=1` with header `x-health-key: <HEALTH_KEY>` (or signed in as platform admin) shows each supplier's state; or the admin Inventory page. |
| Email | Sign in with an email code. |
| Security headers | Any page returns `X-Frame-Options: SAMEORIGIN`; `/widget/<slug>` does not (agencies embed it). |

## 8. When something goes wrong

| Symptom | First check |
|---|---|
| "Application error" on every page | `/api/health`. 503 means the database is unreachable: check Neon. |
| Deploy failed with "Build stopped: these schema changes could delete data" | Working as intended: a code change tried to drop or retype a column. See section 3. |
| Deploy failed otherwise | Vercel → Deployments → the red one → Build Logs. Most often a missing or mistyped setting. |
| Someone is locked out | They can use **Sign in with an email code** on the sign-in page, or an owner resets them from Settings → Team. |
| Emails not arriving | Resend dashboard → Logs, and the domain's DNS records in Resend → Domains. |
