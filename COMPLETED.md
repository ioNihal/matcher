# Completed

Everything below is implemented and, where marked, verified.

Legend: **[v]** verified by an automated test or a script run · **[m]** manually exercised

---

## Foundation

- **[v]** Next.js 16 / React 19 / Tailwind 4 project with TypeScript strict mode and
  `noUncheckedIndexedAccess`.
- **[v]** PostgreSQL 18 role and databases (`findmycrush`, `findmycrush_test`), created
  with `CREATEDB` so the test suite can use `migrate reset`.
- **[v]** Prisma 7 with the `pg` driver adapter. The app builds its own pooled connection
  from `DATABASE_URL`; the CLI uses the unpooled `DIRECT_URL`.
- **[v]** Annotated `.env.example`, gitignored `.env`.
- **[v]** `eslint.config.mjs` (flat config). Kept deliberately minimal: strict type-aware
  rules live in `tsc`, and duplicating them in ESLint is slower for the same errors. What
  remains is what a type checker cannot see — unused code, hook misuse, unsafe promises.
- **[v]** `SKIP_ENV_VALIDATION` for local production builds, scoped so it is never needed
  in production.

## Data model

- **[v]** Prisma schema and two migrations, both applied to the dev and test databases.
- **[v]** `20261003151932_sms_recipient_optional_and_phone_width` — `sms_messages.recipientId`
  made nullable (at the time an OTP is sent the account does not exist yet, so the recipient
  is identified only by `toPhone`) and `users.phone` widened to `VARCHAR(64)` so deletion
  tombstones fit.
- **[v]** Race-safe matching indexes, and a partial unique index per match side.
- **[v]** `scripts/dev-reset.sql` — destructive but idempotent, works against an empty, a
  partial and a fully migrated database.

## The matching engine

`src/lib/matching.ts`

- **[v]** Reciprocal matching under ordered `pg_advisory_xact_lock`, with bounded retry on
  serialization failure.
- **[v]** One match and two notifications per reciprocating pair, guaranteed by a unique
  constraint on the crush pair rather than by a check-then-insert.
- **[v]** Symmetric reads: both sides see the same match.
- **[v]** Three slots, each with a cooldown frozen at submission from the admin setting.
  Changing the setting never retroactively alters an existing slot.
- **[v]** Expired slots reusable, matched slots held permanently.
- **[v]** Expired rows retired inside the user's lock. Duplicate and reciprocal predicates
  include `cooldownUntil`, so a lapsed entry cannot be matched by a racing submission.
  This was a real bug, found and fixed; it is why the predicates are not simply
  `status = 'ACTIVE'`.
- **[v]** `prisma.$queryRaw` for the advisory lock casts the `void` return to text, or
  Prisma fails to deserialize it.
- **[v]** Daily per-user and per-IP submission caps layered on top of the cooldown.

## Authentication

- **[v]** 4-digit PIN, Argon2id, never readable.
- **[v]** SMS OTP: purpose-bound, 15-minute TTL, stored only as an HMAC. The plaintext code
  is absent from the stored `body` and from every log.
- **[v]** Atomic attempt increment and single-use redemption. Concurrent attempts on one
  code cannot both succeed.
- **[v]** Signed, purpose-bound, httpOnly verification cookies.
- **[v]** Login does not reveal whether a number is registered. Per-account lockout with
  configurable attempt limit and duration.
- **[v]** Session management with hashed tokens, revocation, and per-device listing.
- **[v]** PIN reset through the same OTP path.
- **[v]** Rate limiting by phone, IP and IP-hash across OTP sends, logins and submissions.
- **[v]** Account deletion erases the number and PIN hash and destroys both sides' matches.

## SMS

- **[v]** `mock` provider (terminal) and `msg91` provider.
- **[v]** OTP delivered synchronously — a user is waiting on an input box, and a queued
  code could not be reconstructed from an HMAC anyway.
- **[v]** Match notifications queued inside the match transaction, so the match and its
  notifications cannot disagree.
- **[v]** Drain uses `FOR UPDATE SKIP LOCKED` plus a lease on `nextRetryAt`: concurrent
  drains take disjoint sets, and a row held by a worker that dies becomes eligible again.
- **[v]** The drain's write-back tolerates a row that has since been deleted. An account
  deletion mid-drain cascades the SMS row away, and a plain `update` threw `P2025`, which
  rejected the whole batch and stranded every remaining claimed row until its lease
  expired. `updateMany` is used for both the success and failure paths; there is a
  regression test that fails with the old code.
- **[v]** At-least-once delivery, exponential backoff with jitter, five-attempt cap.
- **[v]** Opportunistic inline drain after a match commits; cron is the durable path. There
  are no in-process timers, so a frozen serverless instance cannot stall delivery.
- **[v]** Numbers redacted in all logs and error text.

## API

- **[v]** One response envelope everywhere, with `retryAfterSeconds` on rate limits.
- **[v]** Zod validation on every mutating request.
- **[v]** Origin check against `APP_URL` on mutations (CSRF).
- **[v]** `x-cron-secret` guard on cron routes, constant-time compared.
- **[v]** Auth: OTP request/verify, register, login, logout, pin-reset.
- **[v]** Me: profile, slots, matches, account deletion.
- **[v]** Admin: stats, users (block/unblock), crushes, matches, SMS log, settings.
- **[v]** Cron: sms-drain, maintenance.
- **[v]** Dev-only OTP inbox, hard-disabled when `NODE_ENV === "production"`.
- **[m]** **No HTTP-level route tests** — see TODO.md.

## Interface

- **[v]** Playful Visual design system: plum / blush / violet palette with lime reserved
  for matches, Fraunces + Inter Tight, mobile-first.
- **[m]** Landing page with age gate and consent.
- **[v]** Registration and PIN recovery: OTP → PIN → confirm, with the age and terms
  consent check enforced server-side.
- **[v]** Dashboard: three slots, cooldown state, matches.
- **[v]** Settings: session list, revoke, delete account.
- **[v]** Admin dashboard: counters, user search, block/unblock, crush and match lists,
  SMS log, editable settings with their allowed bounds.
- **[v]** Privacy and Terms pages.
- **[v]** Digit, PIN and OTP inputs with paste support.
- **[v]** `src/proxy.ts` — cookie-presence redirect for `/dashboard`, `/settings`, `/admin`.
  Documented in-file as a UX shortcut, not the security boundary.
- **[m]** Not audited for WCAG — see TODO.md.

## Tooling

- **[v]** Vitest with a `server-only` alias stub so the suite can import server modules.
- **[v]** `tests/setup.ts` forces every test onto `findmycrush_test`.
- **[v]** 101 tests passing: 37 unit (phone normalisation), 24 matching, 35 auth,
  5 SMS queue (delivery, retry, exhaustion, mid-drain deletion, admin kill switch).
- **[v]** `npm run check` — typecheck + lint + tests.
- **[v]** `scripts/tsconfig.json` — a scoped `server-only` → stub mapping so scripts can run
  outside the RSC bundler without disabling the guard application-wide.
- **[v]** `scripts/setup-db.ts` — idempotent role and database provisioning.
- **[v]** `scripts/seed.ts` — idempotent demo data; refuses to run in production.
- **[v]** `scripts/simulate-match.ts` — end-to-end rehearsal that asserts the privacy
  invariant at each step and cleans up after itself.
- **[v]** `vercel.json` with both cron schedules.
- **[v]** Production build succeeds: 30 routes.
- **[m]** `db:setup` never executed against a live superuser — see TODO.md.
