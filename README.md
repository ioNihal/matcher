# Find My Crush

Enter someone's number. If they enter yours back, you both get told. If they don't, nobody
ever finds out — not them, not you.

That single rule is the product. Everything below exists to make it impossible to break
by accident, and to make it obvious when it does break.

---

## The privacy model

This is the part worth reading twice, because it constrains every other decision.

**A one-sided crush is invisible.** When you add a number, nothing is sent to that person
and nothing about the entry is exposed to them. There is no "someone likes you" nudge,
no notification, and no endpoint anywhere that can confirm whether a number is registered.
A target who later signs up sees an empty slot list — the fact that they were previously
entered is never surfaced to them.

**Only reciprocation creates a match.** Both sides must independently add each other. The
match is created inside a single database transaction, and the unique constraint on the
crush pair collapses a double submission into exactly one match.

**Both sides see the same thing.** When a match forms, each person sees the other's
number. This is symmetric by construction, not by convention.

**Slots.** Three per account. Each carries its own cooldown, frozen at submission time from
the admin-configured value (default 30 days) — changing the setting later never
retroactively shortens or extends a slot that already exists. An expired slot becomes
reusable; a matched slot is held permanently.

---

## Stack

| Layer      | Choice                                                        |
| ---------- | ------------------------------------------------------------- |
| Framework  | Next.js 16 (App Router), React 19                             |
| Database   | PostgreSQL 18 via Prisma 7 with `@prisma/adapter-pg`          |
| Validation | Zod 4                                                          |
| Auth       | 4-digit Argon2id PIN + SMS OTP, hand-rolled                    |
| Styling    | Tailwind CSS 4, CSS custom properties                          |
| Tests      | Vitest against a real PostgreSQL database                      |

Requires Node 20.19+.

---

## Getting started

```bash
npm install
cp .env.example .env          # then fill it in
npm run db:setup              # create the app role + both databases (needs a superuser url)
npm run db:deploy             # apply migrations
npm run db:seed               # optional demo data
npm run dev
```

`db:seed` creates six demo users with PIN `1234` (numbers in the `+9190000000xx` range),
two reciprocal matches, and one one-sided crush. Administrator accounts use separate
email/password credentials and are created with `npm run admin:create`.

To rebuild the database from nothing, including the seed:

```bash
npm run db:reset
```

> `db:reset` is destructive. Prisma requires an explicit acknowledgement before an agent
> may run it.

---

## Scripts

| Script                    | Purpose                                                        |
| ------------------------- | -------------------------------------------------------------- |
| `npm run dev`             | Development server                                              |
| `npm run build`           | Production build                                                |
| `npm run check`           | `typecheck` + `lint` + `test`                                   |
| `npm run test`            | Full suite (132 tests) against `TEST_DATABASE_URL`              |
| `npm run test:unit`       | Pure logic, no database                                         |
| `npm run test:integration`| Database-backed suites                                          |
| `npm run simulate`        | End-to-end matching rehearsal against the real database         |
| `npm run db:setup`        | Provision role + databases (idempotent)                         |
| `npm run db:migrate`      | Create and apply a migration in development                     |
| `npm run db:deploy`       | Apply migrations (production)                                    |
| `npm run db:reset`        | Drop, re-migrate, re-seed                                       |
| `npm run db:seed`         | Demo data                                                       |
| `npm run admin:create`    | Create a separate admin login                                    |
| `npm run db:studio`       | Prisma Studio                                                   |

### Running scripts

Anything under `scripts/` runs with `--tsconfig scripts/tsconfig.json`. That file maps the
`server-only` guard to a stub, because `server-only` deliberately throws outside a React
Server Component — which a plain Node script is not. The mapping is scoped to that file
only; putting it in the root tsconfig would disable the guard for the whole application,
which is the one thing the package exists to prevent.

---

## Environment

See `.env.example` for the annotated list. The ones that matter most:

- **`DATABASE_URL`** — used by the running app. On Vercel this must be a **pooled** URL;
  serverless functions open many short-lived connections.
- **`DIRECT_URL`** — used only by the Prisma CLI. Migrations need DDL rights and a stable
  connection, so this must be **unpooled**.
- **`TEST_DATABASE_URL`** — a *separate* database. The suite truncates tables on every run,
  so this must never point at the primary database.
- **`SESSION_SECRET`** — 64+ random hex chars. Rotating it invalidates every session.
- **`OTP_PEPPER`** — 64+ random hex chars. Used for OTP hashes and verification proofs;
  rotating it invalidates live OTPs and unexpired verification proofs.
- **`CRON_SECRET`** — Vercel sends it as `Authorization: Bearer <secret>` to `/api/cron/*`.
- **`SMS_PROVIDER`** — `mock` in development, `msg91` in production. Production refuses to
  start on `mock`.
- **`DEV_TOOLS`** — exposes mock SMS to the admin dashboard in development. Vercel Preview
  requires `PREVIEW_MOCK_SMS=true` and a unique `PREVIEW_MOCK_SMS_KEY` (32+ characters).
  Mock SMS is disabled in Production.
- **`ADMIN_EMAIL` / `ADMIN_PASSWORD`** — credentials consumed by `npm run admin:create`.
  Passwords are Argon2id-hashed. For production provisioning, also set
  `ADMIN_PROVISION_CONFIRM=CREATE_ADMIN`; never commit these values.
- **`SKIP_ENV_VALIDATION`** — skips env validation so a production build can run on a
  laptop. **Never set this in production**; it exists only for local builds.

---

## SMS

Two very different paths, on purpose:

**OTP codes are sent synchronously.** The user is staring at an input box waiting, so a
cron retry is worthless — and since codes are only ever stored as an HMAC, a queue could
not reconstruct the plaintext anyway. A provider failure fails the request and the user is
told to try again. The code is deliberately absent from the stored `body`.

**Match notifications are queued.** They commit in the same transaction as the match, so
the two can never disagree. `FOR UPDATE SKIP LOCKED` plus a lease on `nextRetryAt` makes two
simultaneous drains take disjoint row sets, and delivery is at-least-once — a duplicate
"you got a match" text is harmless, a silently dropped one is not.

A match is followed by an opportunistic inline drain (not awaited; a frozen serverless
instance cannot stall delivery) with `/api/cron/sms-drain` as the durable path.

The match notification body is fixed:

```
You got a match on Find My Crush! Check your dashboard at findmycrush.in
```

---

## Security notes

- PINs are Argon2id. We cannot read them.
- OTP codes, session tokens and IP addresses are stored as keyed HMACs, not plaintext.
  Rotating `SESSION_SECRET` invalidates all three at once.
- OTP redemption is atomic: attempts are incremented with a conditional update and the code
  is consumed with a `WHERE consumedAt IS NULL` guard, so concurrent attempts on the same
  code cannot both succeed.
- Verification tokens are purpose-bound (register vs. reset), signed, httpOnly, and expire
  in 15 minutes.
- Login does not reveal whether a number is registered, and lockout is per-account.
- Mutating routes enforce an origin check against `APP_URL`.
- Every administrative action writes an audit log.
- No analytics, no third-party scripts.

---

## API

All responses share one envelope: `{ ok: true, data }` or
`{ ok: false, error: { code, message, retryAfterSeconds? } }`.

### Auth
```
POST /api/auth/otp/request     request an OTP (register | reset_pin)
POST /api/auth/otp/verify      redeem a code, receive a signed proof cookie
POST /api/auth/register        create the account from a valid proof
POST /api/auth/login           PIN login
POST /api/auth/logout          revoke the current session
POST /api/auth/pin-reset       set a new PIN from a valid proof
```

### Me
```
GET    /api/me                 profile, consents, active sessions
GET    /api/me/slots           slots
POST   /api/me/slots           submit a crush into a free slot
GET    /api/me/matches         matches
DELETE /api/me/account         delete the account
```

### Admin (requires an admin session)
```
GET   /api/admin/stats         dashboard counters
GET   /api/admin/users         list, search, filter
PATCH /api/admin/users         block / unblock
GET   /api/admin/crushes       one-sided crushes (operator-only view)
GET   /api/admin/matches       all matches
GET   /api/admin/sms           SMS log
GET   /api/admin/settings      settings + their allowed bounds
PATCH /api/admin/settings      update settings
```

### Cron (requires the Vercel Bearer secret or `x-cron-secret`)
```
GET  /api/cron/sms-drain      deliver queued match notifications
GET  /api/cron/maintenance    expire stale crushes, sweep OTPs and transient data
```

---

## Testing

Integration tests run against a real database, not a mock. Concurrency behaviour is the
whole point of this service, and a mocked database would happily agree to things Postgres
does not.

```bash
npm test                 # 132 tests
npm run test:integration # matching, auth, sms queue
```

`npm run simulate` is a separate smoke test: it creates two throwaway users, walks the
one-sided → reciprocated → matched path, asserts the privacy invariant holds at each step,
and cleans up after itself.

---

## Deployment

Targets Vercel with Postgres provisioned through the Marketplace. The simplest free
starting point is [Neon](https://neon.com/pricing). Vercel-Managed Neon is billed through
Vercel; Neon-Managed keeps billing in Neon. See the
[Vercel Marketplace storage guide](https://vercel.com/docs/marketplace-storage).

1. Push the repository to GitHub, then import it as a Vercel project.
2. In Vercel Marketplace, install Neon, choose the Free plan and a region near your users
  and Vercel Functions.
3. Create separate database resources for Production and Preview. Connect the Production
  database to Production only, and a synthetic-data demo database to Preview only. Do not
  branch Preview from a Production database containing real users. If enabling automatic
  Preview Branching, branch from the synthetic demo database.
4. Neon provides `DATABASE_URL` (pooled) and `DATABASE_URL_UNPOOLED` (direct). Prisma uses
  `DATABASE_URL_UNPOOLED` for migrations when `DIRECT_URL` is not set. Do not map the
  pooled URL to both variables.
5. Set `SESSION_SECRET`, `OTP_PEPPER`, and `CRON_SECRET` for the required Vercel
  environments. Set `APP_URL` to the canonical site origin. Never set
  `SKIP_ENV_VALIDATION` on Vercel.
6. For Production, set `SMS_PROVIDER=msg91` and the real MSG91 key/template variables.
  Production refuses to start with mock SMS.
7. For Preview, set `SMS_PROVIDER=mock`, `PREVIEW_MOCK_SMS=true`, and a unique
  `PREVIEW_MOCK_SMS_KEY` of at least 32 characters, plus `PREVIEW_DEMO_PHONES` containing
  only fake E.164 numbers reserved for this demo. For the six seeded accounts, use
  `+919000000001` through `+919000000006`. Preview OTP requests outside that list are
  rejected.
8. In Vercel Build Settings, use `npm run db:generate && npm run db:deploy && npm run build`.
  The generated client is not committed, and the Prisma config selects the provider's
  unpooled URL, including the Preview branch URL.
9. Provision the operator account against the intended database with
  `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and `ADMIN_PROVISION_CONFIRM=CREATE_ADMIN`, then run
  `npm run admin:create`. Do this separately for Production and the demo database.
10. `vercel.json` runs both cron jobs once daily, compatible with Vercel Hobby. Match
  notifications are also drained inline; queue retry latency can be up to a day on the
  free plan. Use a paid plan and change the SMS-drain schedule to every few minutes if
  faster retries are required.

The Free plan is useful for friend testing, not an uptime or scale guarantee. Check the
provider's current quotas before inviting people; exceeding a free compute or egress limit
can suspend access until the quota resets.

### Friends Demo

Point your local shell at the Preview database, then run `npm run db:deploy` and
`npm run db:seed` once to create synthetic users and matches. Keep `NODE_ENV` non-production
for this local seed command; never run it against the Production database. Give each friend
a different seeded phone from `+919000000001` to `+919000000006`; all seeded accounts use
PIN `1234`. They sign in at `/login`, add another participant's number to a slot, and both
participants add each other to see a match. Do not share the operator login. For testing
registration or PIN reset, an operator can read the mock code in `/admin` and relay it to
the friend; only the configured fake demo numbers can request those codes.

---

## Layout

```
prisma/
  schema.prisma          data model
  migrations/            applied SQL, checked in
scripts/
  setup-db.ts            provision role + databases
  seed.ts                demo data
  simulate-match.ts      end-to-end rehearsal
  dev-reset.sql          destructive dev reset
src/
  app/
    api/                 route handlers
    (public)/            unauthenticated tier: landing, legal
      (auth)/            signed-out only — a valid session is redirected to /dashboard
    (app)/               member tier: dashboard, settings
    admin/               operator dashboard (+ its own layout)
    proxy.ts             cookie-presence redirect (UX only, not the security boundary)
  components/            UI primitives
    SiteHeader.tsx AppHeader.tsx SiteFooter.tsx Wordmark.tsx   shared chrome
  lib/
    matching.ts          the engine
    otp.ts crypto.ts auth.ts session.ts account.ts
    sms/                 provider + queue
  generated/prisma/      generated client (gitignored)
tests/
  unit/ integration/     132 tests
  unit/api-contract.test.ts   every apiFetch call site vs the methods its route exports
```

### Route tiers

URLs are split with route groups, so grouping costs nothing in the address bar:

| Tier   | Paths                                    | Enforced by                                     |
| ------ | ---------------------------------------- | ----------------------------------------------- |
| public | `/`, `/terms`, `/privacy`                | nothing                                         |
| signed-out only | `/login`, `/register`, `/forgot-pin` | `(public)/(auth)/layout.tsx` — verified session   |
| member | `/dashboard`, `/settings`                | `(app)/layout.tsx` — verified session            |
| operator | `/admin`                               | `admin/layout.tsx` — verified session + `isAdmin` |

`proxy.ts` is a *user-experience* layer, not a security control: it counts the cookie and
redirects to `/login` when one is missing, which saves an anonymous visitor from
downloading a shell that would bounce them immediately. It never inspects the cookie
value. Every real check is server-side and database-verified, and every `/api/admin/*`
handler re-checks with `requireAdmin()`.

That distinction is why the signed-out pages are guarded by a layout instead of the proxy.
A cookie can be stale or forged, and cookie writes are not permitted from a layout, so a
presence-based reverse redirect would ping-pong a visitor between `/login` and
`/dashboard` indefinitely. Verifying first means such a visitor simply sees the sign-in
form.

`api-contract.test.ts` closes a related blind spot: route handlers are exported as bare
constants and clients call them by string path, so a missing method (`apiFetch('/api/me/slots')`
against a route exporting only `POST`) is invisible to the type checker and arrives as a
`405`. It parses both sides and asserts every call site's method exists.
