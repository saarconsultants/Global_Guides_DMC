# Global Guides — Running it on your own computer

Step-by-step for running the platform locally (for trying changes before they go live). You copy commands
into Terminal; you do not need to write code. For the live site, see [DEPLOY.md](./DEPLOY.md).

> If anything breaks: open Claude Code in the project folder and paste the error.

The project folder has a space in its name, so always keep the quotes in the `cd` commands below.

---

## 1. One-time setup

### 1.1 Node.js 20 or newer

```bash
node --version
```

If it prints `v20…` or higher you are set. Otherwise install it (`brew install node`).

### 1.2 A local Postgres database

The app uses Postgres both locally and live. The simplest local option is **Postgres.app**
(https://postgresapp.com): install, open it, click **Initialize**. Then create a database:

```bash
createdb globalguides
```

### 1.3 Settings file

```bash
cd "/Users/bipin/Global Guides/nexus-clone"
cp .env.example apps/web/.env
```

Open `apps/web/.env` in any text editor and set at least:

```env
DATABASE_URL="postgresql://localhost:5432/globalguides"
SESSION_PASSWORD="paste the output of: openssl rand -base64 48"
```

Everything else can stay empty: each line in the file says what happens when it is empty (for example,
without `RESEND_API_KEY` sign-in codes are printed in the Terminal instead of emailed). Never put live keys
in this file unless you mean to test against that supplier, and never commit it (it is ignored by git).

### 1.4 Install, create the tables, add starter data

```bash
cd "/Users/bipin/Global Guides/nexus-clone"
npm install
cd apps/web
npm run db:push     # creates the tables in your local database
npm run db:seed     # starter accounts, agency, templates, commission rules
```

`db:seed` refuses to run against anything but a database on this computer. It prints a password for the
accounts it creates (or uses `SEED_PASSWORD` if you set one). The accounts:

| Role | Email |
|---|---|
| Platform admin | `admin@globalguides.com` |
| Agency owner (Global Guides) | `travel@globalguidesdmc.com` |
| Demo agency owner (Wandermark Travels) | `demo@wandermark.in` |

Optional demo leads, proposals and bookings: `npx tsx prisma/demo-data.ts` (also local-only; re-running
it replaces only its own demo rows).

### 1.5 Run it

```bash
cd "/Users/bipin/Global Guides/nexus-clone"
npm run dev
```

Open http://localhost:3000 and sign in. Press **Ctrl-C** in Terminal to stop.

---

## 2. Everyday commands (run in `apps/web`)

| Command | What it does |
|---|---|
| `npm run dev` | Start the site at http://localhost:3000 (from the repo root works too). |
| `npm run db:push` | Apply schema changes to your local database. |
| `npm run db:check-push` | Show what a deploy would change in the database, without changing anything. |
| `npm run db:studio` | Browse the local data in a web page. |
| `../../node_modules/.bin/tsc --noEmit -p .` | Check the code for type errors (run before every push). |

**Changing the database schema** (`apps/web/prisma/schema.prisma`): keep every change additive (new
tables, new optional columns or columns with a default, new indexes). The live build refuses anything that
could delete data; see DEPLOY.md section 3.

---

## 3. Suppliers in local development

- **Hotels (Unify Stays):** set `UNIFYSTAYS_API_KEY` (a sandbox key works only with the sandbox host, which
  is the default). The sandbox has hotels in its test cities only (Dubai, New Delhi, Paris, Tokyo, Bangkok…).
- **Transfers and activities (Leamigo):** set `LEAMIGO_API_KEY`. Search one city at a time; heavy use has
  taken their test server down before.
- **Flights (Tripjack):** hidden unless `FLIGHTS_ENABLED=1` and `NEXT_PUBLIC_FLIGHTS_ENABLED=1`. Tripjack
  only answers whitelisted IP addresses (IPv4 only), so local calls need your own IP added in their panel.
- Without keys, searches use the built-in sample inventory, shown as indicative prices that cannot be booked.
- Bookings against a sandbox supplier are allowed locally and marked **TEST BOOKING** (no wallet charge).
  Never book against a live supplier key from your computer.

---

## 4. Where things live

```
nexus-clone/
├── .env.example            every setting, with what it does
├── DEPLOY.md               live site guide
├── PRD.md                  original product spec (see its status notes)
├── ARCHITECTURE.md         original plan + "what is actually built"
├── vercel.json             live region, build command, scheduled job
├── apps/web/               the Next.js app
│   ├── app/                pages and API routes
│   ├── components/         UI pieces
│   ├── lib/                business logic (auth, permissions, pricing, tax, email, suppliers)
│   ├── prisma/             schema, safe-push build guard, local seed scripts
│   └── DESIGN.md           the design system in use
├── packages/adapters/      one folder per supplier (unifystays, leamigo, hotelbeds, tripjack)
└── services/tripjack-proxy fixed-IP proxy for Tripjack flights (runs outside Vercel)
```
