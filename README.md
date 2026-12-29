# Globeia Assignment — order tracking

A small internal order-tracking app for Globeia's document services
(police certificates, apostilles, fingerprinting). Staff work orders through
stages (received → docs checked → submitted → issued → delivered, with a
hold/resume detour), customers can check their own order status, and the
`/today` page picks the 10 orders to work on first.

Everything runs against a fixed business date — `TODAY = "2027-01-11"` in
`lib/config.ts`, the only place it is defined — and 12 sample orders from
`data/orders.json`.

Stack: Next.js (App Router), TypeScript strict, Prisma 6 with SQLite, Zod
for API input, Vitest, plain CSS. No login, no UI library.

## Run it

Requires Node 20 LTS (18.18+ also works).

```bash
git clone <this repo>
cd Globeia-Assignment
npm install   # also generates the Prisma client, creates the SQLite
              # tables, and seeds the 12 sample orders (only if empty)
npm test
npm run dev   # http://localhost:3000
```

After cloning, those three commands — `npm install`, `npm test`,
`npm run dev` — are all you need. The database (`prisma/dev.db`, local
SQLite) is created by the `postinstall` script (`scripts/setup-db.mjs`) and
is gitignored; `data/orders.json` is the seed source. `.env` is committed on
purpose: it only points `DATABASE_URL` at the local file — no secrets.

Other scripts:

| Script | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm test` | Vitest suites in `tests/` |
| `npm run db:setup` | Regenerate client, push schema, seed |
| `npm run db:reset` | Drop and recreate the local DB, then reseed (**destroys local changes**) |
| `npm run build && npm start` | Production build/start |

## Pages and API

| Route | What it is |
| --- | --- |
| `/` | Order list with filters (`?stage=ON_HOLD&status=late`, URL-driven) |
| `/orders/[reference]` | Order detail, allowed actions, history |
| `/today` | Part 2: today's top 10 (see below) |
| `/status` | Customer status lookup (reference + email form) |
| `POST /api/orders/[reference]/actions` | Staff actions (below) |
| `GET /api/status?reference=…&email=…` | Customer-safe status JSON |

Actions API body: `{ "type": "advance" | "hold" | "resume", "actor": "Sam",
"reason": "…", "expectedStage": "RECEIVED" }` (`reason` only for `hold`).
Replies: `400` invalid input, `404` unknown order, `409` rule broken or
stale `expectedStage`, `200` with the updated order.

## How the code is organised

- `lib/config.ts` — `TODAY`, the single source of "today".
- `lib/dates.ts` — working-day maths on `YYYY-MM-DD` strings (UTC, so
  timezones can't shift a day). Day 1 is the first working day *after* the
  start date; weekends are skipped, including Saturday receipts (PT‑1006).
- `lib/types.ts` — service/stage vocabularies. SQLite has no enums in
  Prisma 6, so these are plain strings in the DB and TypeScript union types
  are the guardrail.
- `lib/rules.ts` — targets (POLICE_CERT 10, APOSTILLE 7, FINGERPRINT 3
  working days), due dates, late/at-risk status, stage transitions.
  Pure functions, no database.
- `lib/orders.ts` — database reads/writes: row mapping/validation, data
  warnings, and applying actions in a transaction (conditional
  `updateMany` on the current stage + History row together, so two clicks
  can't move an order twice).
- `lib/customer-status.ts` — what customers may see, built field by field.
- `lib/priority.ts` — Part 2 ranking for `/today`.
- `lib/db.ts` — Prisma client singleton.
- `prisma/schema.prisma`, `prisma/seed.ts`, `data/orders.json` — schema,
  seeding (emails trimmed/lowercased, references trimmed/uppercased), data.

Messy-data handling lives in the UI as warnings, never silently fixed:
PT‑1009 shows “On hold with missing reason”, PT‑1007/PT‑1008 show
“Possible duplicate” (same email, service and received date), and orders
whose `neededBy` beats the target show “Customer needs it before target”.

## How the top 10 works (Part 2)

Open orders (not delivered) split into past (due date before 2027-01-11)
and upcoming. Deadline is the earlier of due date and neededBy; daysLeft
counts working days from today to deadline (negative if passed). Past
orders sort by due date (oldest first, then fewer stages left); upcoming
sort by daysLeft, then more stages left, then reference. We take up to
TOP_LIMIT=10 orders: up to PAST_RESERVE=3 from past so overdue work is not
starved, fill from upcoming, then backfill from remaining past. Display
order: upcoming due within 2 working days first, then the past picks, then
the rest.

Bad pick: an on-hold order chased yesterday is picked again today if its
deadline ranks high — the algorithm has no memory of yesterday's effort,
so it can waste a slot re-chasing blocked work. Question for the operations
lead: which orders can you actually move today?

## Choices where the brief was unclear

- **Customer expected date**: shown as the due date unless the order is
  already past it (then the “taking longer than expected” message) or
  delivered (neither). An on-hold order that is not late therefore shows
  the Paused stage text *and* its due date.
- **Customer lookup failures**: wrong reference, wrong email and missing
  parameters all return the identical `404` body, so replies never reveal
  which part was wrong.
- **Actions API destinations are server-derived**: clients send
  `expectedStage`, never a target stage, so `advance` is always exactly one
  step and skipping a stage is impossible via the API.
- **Resume with no recorded `heldFrom`** is rejected (`409`) rather than
  guessed. (Both sample holds have one.)
- **List status filter** offers On track/Delivered as well as the brief's
  Late/At risk; unknown filter values in the URL are ignored.
- **Past-sort tiebreak**: the brief doesn't specify one for equal due date
  and stages left, so reference order is used for determinism.
- **History `at`** is the real timestamp (database default); `businessDate`
  is the fixed `TODAY`. History displays newest first.
- **Prisma setup deviation**: the generator uses `engineType = "client"`
  with the libSQL driver adapter (`lib/db.ts`). The query compiler runs as
  WebAssembly and sends SQL through the adapter, so no native engine
  binaries need downloading to run the app. The data is still a plain
  local SQLite file, and `prisma db push` still creates the tables as
  usual; the trade-off is a less standard Prisma setup to explain.

## Tests

`npm test` runs Vitest suites covering: due dates and late/at-risk lists
against the sample data (including the Jan 13/14 at-risk edge and
Saturday-received PT‑1006); stage transitions (skipping, holding delivered,
blank reasons, resume target); the actions API including stale
`expectedStage` rejected with no history written; customer responses
containing no hold reason and identical wrong-email/wrong-reference replies;
warnings; and the top 10 leaving out only PT‑1012 on the sample data.
API tests run against throwaway `prisma/test-*.db` files created and
deleted by the tests — they never touch `prisma/dev.db`.

## Known gaps

- **No login**: `actor` is a typed name recorded in history. Anyone who can
  reach the app can act on any order. Fine for a demo, not for production.
- **No rate limiting on the customer status lookup**: guesses are not
  throttled (and the page form puts the email in the URL query string).
- **SQLite writes will not persist on serverless hosting** (ephemeral
  filesystem): a real deployment needs a hosted database.
- No pagination (fine at this scale), no holiday calendar, and the business
  date is fixed for the exercise rather than the real clock.
- The test databases mirror the schema with hand-written DDL so
  `npm test` needs no Prisma CLI download — keep them in sync if
  `prisma/schema.prisma` changes.

## TODO: fill in before submitting (personal notes)

These sections are deliberately left blank — they should be in my own
words, from my own experience of doing the task, and are **not** written
for me here.

### Learning Prisma — what confused me

- TODO: What confused you when learning Prisma? (For example: what
  `generate`, `migrate` and `db push` each do; why the client-engine/driver
  adapter setup is used here; transactions and conditional updates.)
- TODO: What clicked eventually, and how would you explain it live?

### How I used AI — and what it got wrong

- TODO: What did you ask the AI to do, phase by phase? What did you check
  yourself (tests, running the app, reading the generated code)?
- TODO: Give real examples of what the AI got wrong or what you had to fix.
  (Leave blank for now — write your own examples here.)

### Time spent

- TODO: Total time, and a rough breakdown. Fill in the table:

| Phase | Time |
| --- | --- |
| 1. Setup, schema, seed | |
| 2. Dates and rules | |
| 3. List, detail, actions API | |
| 4. Customer status | |
| 5. Priority / top 10 | |
| 6. README and fresh-clone check | |
