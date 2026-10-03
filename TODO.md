# Known gaps

Ordered roughly by how much they matter. Nothing here blocks a demo deployment; the first
three are the ones I would not ship without.

## Should fix before real users

- [ ] **`db:setup` has never been run against a live superuser.** It typechecks and lints,
      and the `fmc_app` role it creates already exists locally, but the script itself was
      written after the role was provisioned by hand. Run it once against a fresh Postgres
      to confirm the grants are sufficient — in particular whether `ALTER DEFAULT
      PRIVILEGES` run as the superuser actually covers tables that `fmc_app` will create
      during migrations.
- [ ] **No HTTP-level route tests.** The 96 tests exercise the service layer against a real
      database, but no test drives an actual route handler. Untested at that layer: cookie
      attributes, the `x-cron-secret` header, the origin check, and the error envelope.
      Each of those is small and each is exactly the kind of thing that silently drifts.
- [ ] **MSG91 has never sent a real message.** The provider is implemented against the
      documented API shape and `mock` is fully exercised, but no live SMS has been
      delivered. Template IDs need to be created in the MSG91 dashboard, and the sender ID
      needs DLT registration in India before delivery works at all.

## Worth doing

- [ ] **No monitoring on SMS failures.** `sms_messages` records every outcome and the admin
      dashboard shows the counts, but nobody is paged when delivery starts failing. A
      silent provider outage means matches forming with no notification.
- [ ] **No backup restore drill.** Deleting an account is irreversible by design; that is
      only defensible if the database itself is recoverable. Nobody has restored from a
      backup to confirm it works.
- [ ] **Admin accounts have no second factor.** An admin can read full phone numbers and
      every one-sided crush. `loginMaxFailedAttempts` protects the PIN, but a compromised
      admin PIN is a privacy incident, not just an inconvenience.
- [ ] **No WCAG audit.** Keyboard traps, focus order on the OTP and PIN inputs, and
      screen-reader labelling on the slot grid have not been checked against a real
      assistive technology.
- [ ] **Rate limit rows are never pruned by age.** `sweepTransientData` clears expired
      sessions and OTPs; confirm it also bounds `rate_limits` before the table grows large
      enough to slow the hot path.

## Deliberately not done

- [ ] **No password recovery fallback.** A user who loses both their phone and their PIN
      cannot get back in. Adding email would mean storing an identifier we currently have
      no reason to hold, which is a real privacy cost for a real recovery benefit. Worth a
      product decision rather than an engineering one.
- [ ] **No account export.** There is nothing beyond the data the user already supplied and
      can see, so an export endpoint would be a UI over existing rows.
- [ ] **No localisation.** Copy is English-only and hardcoded in components.
- [ ] **No load testing.** Concurrency correctness is proven (the suite includes a storm of
      simultaneous opposite submissions) but throughput under real traffic is unmeasured.
      The advisory locks serialise per user pair, which is the right trade at this scale.

## Known rough edges

- [ ] **`src/proxy.ts` is a UX shortcut, not a security boundary.** It only checks that a
      session cookie is *present*. A forged cookie gets past it and is rejected by
      `requireUser()` on the data fetch. This is deliberate and documented in the file, but
      it means the redirect cannot be relied on for access control.
- [ ] **`db:reset` requires an interactive-ish acknowledgement.** Prisma refuses to let an
      agent run `migrate reset` without an explicit consent string in the environment,
      which is correct behaviour but surprises anyone automating a fresh setup.
