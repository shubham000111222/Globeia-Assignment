# Globeia order tracking

A small internal app for tracking Globeia document-service orders (police
certificates, apostilles and fingerprinting) from receipt to delivery.

- **Staff** can browse and filter orders, advance/hold/resume them from the
  detail page, and see a full history of every move.
- **Customers** can look up their own order with a reference + email and see
  a plain-language status — nothing internal.
- **`/today`** picks the 10 orders to work on first (Part 2, explained below).

The app runs on a fixed business date — `TODAY = "2027-01-11"`, defined only
in `lib/config.ts` — with the 12 sample orders in `data/orders.json`.

**Stack:** Next.js (App Router), TypeScript strict, Prisma 6 + SQLite, Zod,
Vitest, plain CSS. No login, no UI library.

## Quick start (local)

Requires Node 20 LTS (18.18+ also works).

```bash
git clone <this repo>
cd Globeia-Assignment
npm install   # also generates the Prisma client, creates the SQLite
              # tables, and seeds the 12 sample orders (only if empty)
npm test
npm run dev   # http://localhost:3000
```

Those three commands are all you need after cloning. Notes:

- The database is a local SQLite file at `prisma/dev.db`, created by the
  `postinstall` script (`scripts/setup-db.mjs`) and gitignored.
  `data/orders.json` is the seed source; seeding never overwrites an
  existing database.
- `.env` is committed on purpose: it only sets
  `DATABASE_URL="file:./dev.db"`. There are no secrets in this repo.

| Script | Purpose |
| --- | --- |
| `npm run dev` | Development server |
| `npm test` | Vitest suites in `tests/` |
| `npm run build && npm start` | Production build, then serve |
| `npm run db:setup` | Generate client, push schema, seed |
| `npm run db:reset` | Recreate the local DB and reseed (**destroys local changes**) |

## Hosted demo (Render free)

- **Build command:** `npm install && npm run build` (install runs
  `postinstall`, which creates the tables and seeds the sample data)
- **Start command:** `npm start` (ensures tables/seed on boot, then serves
  on Render's `PORT`)
- **Environment variables:** none required — Render provides `PORT`
  automatically
- **Blueprint:** `render.yaml` in the repo root holds the same settings
  (Render → New → Blueprint → pick this repo). It points at the branch the
  code is on; if the pull request is merged into `main` first, delete the
  `branch:` line so the service deploys `main`.
- TODO: add the deployed Render URL here once it is live.

Free instances spin down when idle, so the first request may take
about a minute to wake. The SQLite database lives on an ephemeral filesystem:
changes made in the demo are lost on restart or redeploy, and the sample
data is reseeded.

## What you can do

### As staff

- **Order list (`/`)** — every order with reference, customer, service,
  stage, due date, needed-by, status and warnings. Filter by stage and/or
  status via the URL, e.g. `?stage=ON_HOLD&status=late`.
- **Order detail (`/orders/[reference]`)** — full facts, hold details,
  warnings, action buttons, and history (real timestamp plus the fixed
  business date). Actions need your name (recorded in history); holds need
  a reason. Only valid buttons are shown — the server re-checks everything.

### As a customer

- **Status lookup (`/status`)** — enter the reference and the email used to
  order. You get your reference, the service in words, a plain-language
  stage, and either an expected date or a “taking longer than expected”
  message. A wrong reference and a wrong email get the identical error.

### Routes

| Route | Description |
| --- | --- |
| `/` | Order list with URL filters |
| `/orders/[reference]` | Detail, actions, history |
| `/today` | Today's top 10 (Part 2) |
| `/status` | Customer lookup page |
| `POST /api/orders/[reference]/actions` | Staff actions (see below) |
| `GET /api/status?reference=…&email=…` | Customer-safe status JSON |

Actions API body:

```json
{ "type": "advance", "actor": "Sam", "expectedStage": "RECEIVED" }
{ "type": "hold", "actor": "Sam", "reason": "Waiting for document", "expectedStage": "SUBMITTED" }
```

Responses: `200` updated order, `400` invalid input, `404` unknown order,
`409` rule broken or stale `expectedStage`.

## Business rules in brief

- **Working days** are Monday–Friday, no holidays. Day 1 is the first
  working day *after* the received date (so Saturday-received PT-1006
  still counts correctly). All dates are `YYYY-MM-DD` handled in UTC.
- **Targets:** POLICE_CERT 10, APOSTILLE 7, FINGERPRINT 3 working days to
  the due date.
- **Late** = not delivered and due date before today. **At risk** = not
  delivered and due date from today through today + 2 working days
  (2027-01-13 at risk, 2027-01-14 not, for `TODAY = 2027-01-11`).
  A hold does not pause the clock — on-hold orders can be late/at-risk —
  and `neededBy` never changes late/at-risk (it affects warnings and the
  top-10 deadline only).
- **Stages:** `RECEIVED → DOCS_CHECKED → SUBMITTED → ISSUED → DELIVERED`,
  plus `ON_HOLD`. `advance` moves exactly one step (never from `ON_HOLD`
  or `DELIVERED`); `hold` needs a non-blank reason and remembers the stage
  in `heldFrom`; `resume` returns there and clears the hold fields. Every
  move sets `stageSince = TODAY`.
- **Messy sample data is flagged, not fixed:** PT-1009 “On hold with missing
  reason”, PT-1007/PT-1008 “Possible duplicate” (same email, service and
  received date), and “Customer needs it before target” whenever
  `neededBy` is earlier than the target due date. Emails are normalised
  (trimmed/lowercased) and references trimmed/uppercased on seed and lookup.

## How the top 10 works (Part 2)

Open orders (not delivered) are split into past-due and upcoming. Each
order's deadline is the earlier of its due date and needed-by date, and
`daysLeft` is the working days from today to that deadline (negative once
passed). Past orders sort by due date, oldest first, then fewest stages
left. Upcoming orders sort by `daysLeft`, then most stages left, then
reference. Selection fills `TOP_LIMIT` (10) places with up to
`PAST_RESERVE` (3) past orders first — so overdue work is not starved —
then upcoming orders, then any remaining past orders. Display shows
upcoming orders with `daysLeft` of 2 or less first, then the past picks,
then the rest.

Bad pick: an on-hold order chased yesterday is picked again today if its
deadline ranks high — the algorithm has no memory of yesterday's effort,
so it can waste a slot re-chasing blocked work. Question for the operations
lead: which orders can you actually move today?

## Code map

| File | Responsibility |
| --- | --- |
| `lib/config.ts` | `TODAY` — the single source of “today” |
| `lib/dates.ts` | Working-day maths on `YYYY-MM-DD` strings (UTC) |
| `lib/types.ts` | Service/stage vocabularies (DB strings + TS unions) |
| `lib/rules.ts` | Targets, due dates, late/at-risk, transitions (pure) |
| `lib/orders.ts` | DB reads/writes, row validation, warnings, transactional actions |
| `lib/customer-status.ts` | Customer-safe response, built field by field |
| `lib/priority.ts` | Part 2 ranking behind `/today` (pure) |
| `lib/db.ts` | Prisma client (client engine + libSQL adapter) |
| `prisma/`, `data/orders.json` | Schema, seed script, sample data |
| `scripts/setup-db.mjs` | `postinstall`: generate, create tables, seed if empty |
| `scripts/start.mjs` | `npm start`: ensure DB, seed if empty, then serve |

Actions are written transactionally in `lib/orders.ts`: a conditional
`updateMany` on the expected current stage plus the History row, so two
clicks cannot move an order twice. SQLite has no enums in Prisma 6, so
stage/service are TEXT columns guarded by the TypeScript unions in
`lib/types.ts` and validated when rows are mapped.

## Choices where the brief was unclear

- **Customer expected date** is the due date, unless the order is already
  past it (then the “taking longer than expected” message) or delivered
  (neither). An on-hold order that is not late therefore shows the Paused
  text *and* its due date.
- **Lookup failures are indistinguishable:** wrong reference, wrong email
  and missing parameters all return the same `404` body.
- **Action destinations are server-derived:** clients send
  `expectedStage`, never a target stage, so skipping a stage via the API
  is impossible.
- **`resume` without a recorded `heldFrom`** is rejected (`409`) rather
  than guessed.
- **List filters** also offer On track/Delivered (beyond the brief's
  Late/At risk); unknown URL filter values are ignored.
- **Top-10 past-sort tiebreak** beyond the brief: reference order, for
  determinism.
- **History** shows the real timestamp (`at`, database default) alongside
  the fixed business date, newest first.
- **Prisma client engine + libSQL adapter:** the query compiler runs as
  WebAssembly and sends SQL through the adapter, so no native engine
  binaries are needed at runtime. Data is still a plain local SQLite file
  and `prisma db push` still creates the tables; the trade-off is a less
  standard Prisma setup.
- **Build-time packages are dependencies, not devDependencies** (`prisma`,
  `tsx`, `typescript`, `@types/*`, `vitest`), so a production install on
  Render includes everything `postinstall` and `next build` (which
  type-checks tests too) need.

## Tests

`npm test` (Vitest) covers: due dates and the late/at-risk lists for the
sample data (including the Jan 13/14 edge and Saturday-received PT-1006);
transitions (skipping, holding delivered, blank reasons, resume target);
the actions API including stale `expectedStage` writing no history;
customer responses with no leaked hold reason and identical
wrong-email/wrong-reference replies; warnings; and the top 10 leaving out
only PT-1012. API tests use throwaway `prisma/test-*.db` files that are
created and deleted by the tests — they never touch `prisma/dev.db`.

## Known gaps

- **No login.** `actor` is a typed name written to history. Anyone who can
  reach the app can act on any order — fine for a demo, not production.
- **No rate limiting on the customer status lookup.** Guesses are not
  throttled, and the page form puts the email in the URL query string.
- **SQLite writes will not persist on serverless hosting** (ephemeral
  filesystem). A real deployment needs a hosted database.
- No pagination (fine at this scale), no holiday calendar, and the
  business date is fixed for the exercise rather than the real clock.
- Test databases mirror the schema with hand-written DDL so `npm test`
  needs no Prisma CLI download — keep them in sync if
  `prisma/schema.prisma` changes.

## Notes (personal write-up)

### Learning Prisma and what confused me

Understanding the split between `prisma generate` (builds the typed client in
`node_modules`) and `prisma db push` (creates/syncs the SQLite tables) was the
biggest early hurdle. Also, SQLite in Prisma 6 has no enums, so `stage` and
`service` are `String` columns validated with TypeScript unions and Zod;
`file:./dev.db` resolves relative to `prisma/schema.prisma` rather than the
repo root; and `updateMany` with `where: { reference, stage: expectedStage }`
inside `db.$transaction` is needed instead of `update`, to guard against
concurrent moves.

### How I used AI and what it got wrong

I used AI phase by phase (schema/seed, date and rule helpers, API/UI, customer
status, priority ranking, README and Render prep), verifying each step with
tests and builds. Mistakes I caught and fixed: a TypeScript type annotation
left in a plain `.mjs` file (`scripts/setup-db.mjs`); both API test files
running `prisma db push` in parallel, which hit Vitest's 10s `hookTimeout`
and left two stray `.db` files (replaced by the shared
`tests/helpers/test-db.ts` helper, which gives each suite a throwaway
database and creates the tables with inline DDL); `align-items: end` in
`app/globals.css` triggering an autoprefixer warning (changed to
`flex-end`); keeping `prisma` and `tsx` in `devDependencies` (breaks Render
builds under `NODE_ENV=production`) and not running DB setup on `npm start`;
and reading `DATABASE_URL` with `??` rather than `||`, so an explicitly set
value is never silently replaced by the local default.

### Time spent

~1 hour in total, across all six phases (setup/schema/seed, dates and rules,
list/detail/actions API, customer status, priority ranking, and README plus
the fresh-clone check). The per-phase breakdown was not tracked, so it is
not guessed here.
