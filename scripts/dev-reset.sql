-- Destructive: wipes the entire schema so migrations can be replayed from zero.
--
-- Safe to run only against a throwaway development or test database. Every
-- statement is IF EXISTS / guarded so the script is idempotent and also works
-- against a brand-new database where nothing has been created yet.
--
--   psql -d findmycrush_test -f scripts/dev-reset.sql
--   npx prisma migrate deploy
--
-- DROP TABLE ... CASCADE removes the rows with the tables, so no separate
-- TRUNCATE is needed.

DROP TABLE IF EXISTS
  "audit_logs",
  "sms_messages",
  "matches",
  "crushes",
  "otps",
  "sessions",
  "app_settings",
  "rate_limits",
  "users"
CASCADE;

DROP TYPE IF EXISTS
  "UserStatus",
  "OtpPurpose",
  "CrushStatus",
  "SmsTemplate",
  "SmsStatus"
CASCADE;

-- Clear the migration ledger last, so a failure above leaves the history intact
-- and the database is never left claiming migrations ran when they did not.
DO $$
BEGIN
  IF to_regclass('"_prisma_migrations"') IS NOT NULL THEN
    DELETE FROM "_prisma_migrations";
  END IF;
END
$$;
