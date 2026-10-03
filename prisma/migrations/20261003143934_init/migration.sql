-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'BLOCKED', 'DELETED');

-- CreateEnum
CREATE TYPE "OtpPurpose" AS ENUM ('REGISTER', 'RESET_PIN');

-- CreateEnum
CREATE TYPE "CrushStatus" AS ENUM ('ACTIVE', 'MATCHED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "SmsTemplate" AS ENUM ('OTP_VERIFY', 'MATCH_NOTIFICATION');

-- CreateEnum
CREATE TYPE "SmsStatus" AS ENUM ('QUEUED', 'SENT', 'DELIVERED', 'FAILED', 'SKIPPED');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "phone" VARCHAR(16) NOT NULL,
    "phoneLast2" VARCHAR(2) NOT NULL,
    "pinHash" VARCHAR(255) NOT NULL,
    "isAdmin" BOOLEAN NOT NULL DEFAULT false,
    "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
    "failedLogins" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "ageVerifiedAt" TIMESTAMP(3),
    "termsAcceptedAt" TIMESTAMP(3),
    "privacyAcceptedAt" TIMESTAMP(3),
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "tokenHash" VARCHAR(64) NOT NULL,
    "userAgent" VARCHAR(300),
    "ipHash" VARCHAR(64),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "lastUsedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "otps" (
    "id" UUID NOT NULL,
    "phone" VARCHAR(16) NOT NULL,
    "purpose" "OtpPurpose" NOT NULL,
    "codeHash" VARCHAR(128) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "providerMsgId" VARCHAR(128),
    "ipHash" VARCHAR(64),
    "userId" UUID,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "otps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crushes" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "slotIndex" INTEGER NOT NULL,
    "targetPhone" VARCHAR(16) NOT NULL,
    "targetUserId" UUID,
    "status" "CrushStatus" NOT NULL DEFAULT 'ACTIVE',
    "cooldownUntil" TIMESTAMP(3) NOT NULL,
    "matchedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "crushes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "matches" (
    "id" UUID NOT NULL,
    "userLowId" UUID NOT NULL,
    "userHighId" UUID NOT NULL,
    "crushLowId" UUID NOT NULL,
    "crushHighId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "matches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sms_messages" (
    "id" UUID NOT NULL,
    "matchId" UUID,
    "otpId" UUID,
    "recipientId" UUID NOT NULL,
    "toPhone" VARCHAR(16) NOT NULL,
    "template" "SmsTemplate" NOT NULL,
    "body" VARCHAR(1000) NOT NULL,
    "provider" VARCHAR(32) NOT NULL,
    "providerMsgId" VARCHAR(128),
    "status" "SmsStatus" NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextRetryAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastError" VARCHAR(500),
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sms_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rate_limits" (
    "key" VARCHAR(300) NOT NULL,
    "windowStart" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "count" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rate_limits_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "app_settings" (
    "key" VARCHAR(64) NOT NULL,
    "value" JSONB NOT NULL,
    "updatedBy" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "app_settings_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "actorId" UUID,
    "action" VARCHAR(80) NOT NULL,
    "entity" VARCHAR(40),
    "entityId" VARCHAR(80),
    "metadata" JSONB,
    "ipHash" VARCHAR(64),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_phone_key" ON "users"("phone");

-- CreateIndex
CREATE INDEX "users_status_idx" ON "users"("status");

-- CreateIndex
CREATE INDEX "users_createdAt_idx" ON "users"("createdAt");

-- CreateIndex
CREATE INDEX "users_lastLoginAt_idx" ON "users"("lastLoginAt");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_tokenHash_key" ON "sessions"("tokenHash");

-- CreateIndex
CREATE INDEX "sessions_userId_idx" ON "sessions"("userId");

-- CreateIndex
CREATE INDEX "sessions_expiresAt_idx" ON "sessions"("expiresAt");

-- CreateIndex
CREATE INDEX "otps_phone_purpose_createdAt_idx" ON "otps"("phone", "purpose", "createdAt");

-- CreateIndex
CREATE INDEX "otps_expiresAt_idx" ON "otps"("expiresAt");

-- CreateIndex
CREATE INDEX "crushes_targetPhone_status_idx" ON "crushes"("targetPhone", "status");

-- CreateIndex
CREATE INDEX "crushes_targetUserId_idx" ON "crushes"("targetUserId");

-- CreateIndex
CREATE INDEX "crushes_status_cooldownUntil_idx" ON "crushes"("status", "cooldownUntil");

-- CreateIndex
CREATE INDEX "crushes_userId_status_idx" ON "crushes"("userId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "crushes_userId_slotIndex_key" ON "crushes"("userId", "slotIndex");

-- CreateIndex
CREATE UNIQUE INDEX "matches_crushLowId_key" ON "matches"("crushLowId");

-- CreateIndex
CREATE UNIQUE INDEX "matches_crushHighId_key" ON "matches"("crushHighId");

-- CreateIndex
CREATE INDEX "matches_createdAt_idx" ON "matches"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "matches_userLowId_userHighId_key" ON "matches"("userLowId", "userHighId");

-- CreateIndex
CREATE UNIQUE INDEX "sms_messages_otpId_key" ON "sms_messages"("otpId");

-- CreateIndex
CREATE INDEX "sms_messages_status_nextRetryAt_idx" ON "sms_messages"("status", "nextRetryAt");

-- CreateIndex
CREATE INDEX "sms_messages_createdAt_idx" ON "sms_messages"("createdAt");

-- CreateIndex
CREATE INDEX "sms_messages_recipientId_idx" ON "sms_messages"("recipientId");

-- CreateIndex
CREATE UNIQUE INDEX "sms_messages_matchId_recipientId_key" ON "sms_messages"("matchId", "recipientId");

-- CreateIndex
CREATE INDEX "rate_limits_expiresAt_idx" ON "rate_limits"("expiresAt");

-- CreateIndex
CREATE INDEX "audit_logs_createdAt_idx" ON "audit_logs"("createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_actorId_idx" ON "audit_logs"("actorId");

-- CreateIndex
CREATE INDEX "audit_logs_action_idx" ON "audit_logs"("action");

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "otps" ADD CONSTRAINT "otps_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crushes" ADD CONSTRAINT "crushes_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crushes" ADD CONSTRAINT "crushes_targetUserId_fkey" FOREIGN KEY ("targetUserId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "matches" ADD CONSTRAINT "matches_userLowId_fkey" FOREIGN KEY ("userLowId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "matches" ADD CONSTRAINT "matches_userHighId_fkey" FOREIGN KEY ("userHighId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "matches" ADD CONSTRAINT "matches_crushLowId_fkey" FOREIGN KEY ("crushLowId") REFERENCES "crushes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "matches" ADD CONSTRAINT "matches_crushHighId_fkey" FOREIGN KEY ("crushHighId") REFERENCES "crushes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sms_messages" ADD CONSTRAINT "sms_messages_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sms_messages" ADD CONSTRAINT "sms_messages_otpId_fkey" FOREIGN KEY ("otpId") REFERENCES "otps"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sms_messages" ADD CONSTRAINT "sms_messages_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Hand-written constraints that Prisma cannot express declaratively.
-- ---------------------------------------------------------------------------

-- A user may hold only ONE live crush on any given number, but an expired
-- crush no longer blocks re-submitting that number once the cooldown elapses.
-- A plain UNIQUE(user_id, target_phone) would forbid that forever, so this is
-- a partial unique index. It is enforced by Postgres, which means the check is
-- race-safe under concurrent submissions — the application-level check in
-- matching.ts is a fast path, this index is the actual guarantee.
CREATE UNIQUE INDEX "crushes_user_live_target_uniq"
  ON "crushes" ("userId", "targetPhone")
  WHERE "status" <> 'EXPIRED';

-- Supports the reciprocal lookup that drives mutual matching:
--   WHERE userId = <other user> AND targetPhone = <my phone> AND status = 'ACTIVE'
CREATE INDEX "crushes_reciprocal_lookup_idx"
  ON "crushes" ("userId", "targetPhone")
  WHERE "status" = 'ACTIVE';

-- Cooldown sweep: finds ACTIVE crushes whose slot has expired.
CREATE INDEX "crushes_expiry_sweep_idx"
  ON "crushes" ("cooldownUntil")
  WHERE "status" = 'ACTIVE';
