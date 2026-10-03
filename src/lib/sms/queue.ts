import 'server-only'
import { Prisma } from '@/generated/prisma/client'
import { db } from '@/lib/db'
import { logger } from '@/lib/logger'
import { getBooleanSetting, getNumericSetting } from '@/lib/settings'
import { maskPhone } from '@/lib/phone'
import { getSmsProvider, SmsProviderError, type SmsProvider } from './provider'
import { matchNotificationBody } from './templates'

const MAX_ATTEMPTS = 5
const CLAIM_LEASE_SECONDS = 60
const BASE_BACKOFF_SECONDS = 30
const MAX_BACKOFF_SECONDS = 3600

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  )
}

function redactError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return message.replace(/\+?91\d{10}/g, '+91••••••••••').slice(0, 500)
}

function backoffMs(attempts: number): number {
  const exponential = BASE_BACKOFF_SECONDS * 2 ** Math.max(0, attempts - 1)
  const capped = Math.min(exponential, MAX_BACKOFF_SECONDS)
  // Jitter stops a batch of failures from retrying in lockstep.
  const jitter = capped * 0.25 * Math.random()
  return Math.round((capped + jitter) * 1000)
}

// ---------------------------------------------------------------------------
// OTP — delivered synchronously
// ---------------------------------------------------------------------------

/**
 * Sends a one-time password immediately and records the attempt.
 *
 * OTPs are deliberately NOT queued. The user is staring at a 6-digit input box
 * waiting for it, so a cron-driven retry is worthless; and because the code is
 * only ever stored as an HMAC, the queue could not reconstruct it anyway.
 * A provider failure here fails the request outright, and the caller surfaces a
 * "try again" message.
 *
 * Runs outside the caller's transaction: a slow HTTP call must never hold a
 * database transaction open.
 */
export async function deliverOtp(input: {
  otpId: string
  to: string
  code: string
  purpose: 'REGISTER' | 'RESET_PIN'
}): Promise<{ delivered: boolean }> {
  const ttlSeconds = await getNumericSetting('otpTtlSeconds')
  const minutes = Math.max(1, Math.round(ttlSeconds / 60))
  const provider = getSmsProvider()

  // The code is deliberately absent from the stored body.
  //
  // Storing it verbatim would defeat the point of only ever persisting an HMAC:
  // anyone able to read this table — a leaked backup, an over-broad admin query,
  // a stray log line — would otherwise be able to redeem any live code without
  // ever guessing it. The audit value of the row is in knowing that a code was
  // sent, to whom, and with what outcome, not in the digits themselves.
  const sms = await db.smsMessage.create({
    data: {
      otpId: input.otpId,
      toPhone: input.to,
      template: 'OTP_VERIFY',
      body: `[OTP ${input.purpose} redacted; expires in ${minutes} minutes]`,
      provider: provider.name,
      status: 'QUEUED',
    },
  })

  try {
    const result = await provider.sendOtp({ to: input.to, code: input.code, purpose: input.purpose })

    await db.smsMessage.update({
      where: { id: sms.id },
      data: {
        status: 'SENT',
        sentAt: new Date(),
        attempts: 1,
        providerMsgId: result.providerMessageId,
      },
    })

    return { delivered: true }
  } catch (error) {
    await db.smsMessage.update({
      where: { id: sms.id },
      data: {
        status: 'FAILED',
        attempts: 1,
        lastError: redactError(error),
      },
    })
    logger.warn('OTP delivery failed', {
      otpId: input.otpId,
      to: maskPhone(input.to),
      purpose: input.purpose,
      error,
    })
    return { delivered: false }
  }
}

// ---------------------------------------------------------------------------
// Match notifications — queued
// ---------------------------------------------------------------------------

/**
 * Queues the two match notifications inside the caller's transaction, so the
 * match row and its notifications commit together.
 *
 * Idempotency is structural rather than procedural: the unique constraint on
 * (matchId, recipientId) means that if two submissions race and both observe a
 * reciprocal crush, the second insert is rejected by Postgres and collapses to
 * one row per recipient. Nothing here needs to check for duplicates first.
 */
export async function enqueueMatchNotifications(
  tx: Prisma.TransactionClient,
  input: { matchId: string; recipients: Array<{ userId: string; phone: string }> },
): Promise<number> {
  const body = matchNotificationBody()
  const provider = getSmsProvider()

  let enqueued = 0
  for (const recipient of input.recipients) {
    try {
      await tx.smsMessage.create({
        data: {
          matchId: input.matchId,
          recipientId: recipient.userId,
          toPhone: recipient.phone,
          template: 'MATCH_NOTIFICATION',
          body,
          provider: provider.name,
          status: 'QUEUED',
        },
      })
      enqueued += 1
    } catch (error) {
      if (isUniqueViolation(error)) {
        logger.info('Match SMS already queued, collapsing duplicate', {
          matchId: input.matchId,
          recipientId: recipient.userId,
        })
        continue
      }
      throw error
    }
  }

  return enqueued
}

// ---------------------------------------------------------------------------
// Drain
// ---------------------------------------------------------------------------

interface ClaimedRow {
  id: string
  toPhone: string
  template: 'OTP_VERIFY' | 'MATCH_NOTIFICATION'
  attempts: number
}

export interface DrainResult {
  claimed: number
  sent: number
  failed: number
  skipped: number
}

/**
 * Claims queued match notifications and delivers them.
 *
 * Concurrency-safe in two layers:
 *  1. `FOR UPDATE SKIP LOCKED` makes two simultaneous drains take disjoint sets
 *     of rows rather than blocking each other or double-claiming.
 *  2. Claiming advances `nextRetryAt` by a lease, so a row held by a worker that
 *     then dies becomes eligible again when the lease expires.
 *
 * The result is at-least-once rather than exactly-once delivery. A duplicate
 * "you got a match" text is harmless; a silently dropped one is not.
 *
 * Only QUEUED rows reach here, and OTP rows are never QUEUED (see
 * `deliverOtp`), so the drain never needs the plaintext code.
 *
 * Invoked opportunistically right after a match commits, and from the cron
 * route. There are no in-process timers, so a frozen serverless instance
 * cannot stall delivery.
 */
export async function drainSmsQueue(
  limit = 20,
  providerOverride?: SmsProvider,
): Promise<DrainResult> {
  const provider = providerOverride ?? getSmsProvider()
  const result: DrainResult = { claimed: 0, sent: 0, failed: 0, skipped: 0 }

  if (!(await getBooleanSetting('smsEnabled'))) {
    const disabled = await db.smsMessage.updateMany({
      where: { status: 'QUEUED' },
      data: { status: 'SKIPPED', lastError: 'SMS delivery disabled by administrator' },
    })
    if (disabled.count > 0) {
      logger.warn('SMS queue bypassed: delivery disabled by administrator', {
        count: disabled.count,
      })
      result.skipped = disabled.count
    }
    return result
  }

  const claimed = await db.$queryRaw<ClaimedRow[]>(
    Prisma.sql`
      UPDATE sms_messages m
      SET
        "attempts" = m."attempts" + 1,
        "nextRetryAt" = now() + make_interval(secs => ${CLAIM_LEASE_SECONDS}),
        "updatedAt" = now()
      WHERE m."id" IN (
        SELECT s."id"
        FROM sms_messages s
        WHERE s."status" = 'QUEUED'
          AND s."nextRetryAt" <= now()
          AND s."attempts" < ${MAX_ATTEMPTS}
        ORDER BY s."createdAt" ASC
        FOR UPDATE SKIP LOCKED
        LIMIT ${limit}
      )
      RETURNING m."id", m."toPhone", m."template", m."attempts"
    `,
  )

  result.claimed = claimed.length

  for (const row of claimed) {
    try {
      const sendResult =
        row.template === 'MATCH_NOTIFICATION'
          ? await provider.sendMatchNotification({ to: row.toPhone })
          : { providerMessageId: 'n/a' }

      // `updateMany`, not `update`: the recipient may have deleted their account
      // between the claim and this write, which cascades the row away. `update`
      // would throw P2025 and reject the whole batch, stranding every remaining
      // claimed row until its lease expired.
      await db.smsMessage.updateMany({
        where: { id: row.id },
        data: {
          status: 'SENT',
          sentAt: new Date(),
          providerMsgId: sendResult.providerMessageId,
          lastError: null,
        },
      })
      result.sent += 1
    } catch (error) {
      const retryable = error instanceof SmsProviderError ? error.retryable : true
      const exhausted = row.attempts >= MAX_ATTEMPTS

      await db.smsMessage.updateMany({
        where: { id: row.id },
        data: {
          status: exhausted || !retryable ? 'FAILED' : 'QUEUED',
          lastError: redactError(error),
          nextRetryAt: new Date(Date.now() + backoffMs(row.attempts)),
        },
      })

      result.failed += 1
      logger.warn('SMS delivery failed', {
        smsId: row.id,
        template: row.template,
        to: maskPhone(row.toPhone),
        attempt: row.attempts,
        retryable,
        exhausted,
        error,
      })
    }
  }

  return result
}