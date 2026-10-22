import 'server-only'
import { db } from './db'
import { generateOtp, hashOtp, issueVerificationToken, verifyOtpHash } from './crypto'
import { logger } from './logger'
import { normalizeIndianPhone } from './phone'
import { getSettings } from './settings'
import { consumeRateLimit, rateLimitKeys, rateLimitWindows } from './rate-limit'
import { deliverOtp } from './sms/queue'
import type { OtpPurpose } from '@/generated/prisma/enums'
import { env } from './env'
import { ApiError } from './api'

export type VerificationPurpose = 'REGISTER' | 'RESET_PIN'

/** Minimum gap between two codes for the same phone number. */
const RESEND_COOLDOWN_SECONDS = 45

export class OtpError extends Error {
  constructor(
    message: string,
    readonly code:
      | 'INVALID_PHONE'
      | 'RATE_LIMITED'
      | 'DELIVERY_FAILED'
      | 'INVALID_CODE'
      | 'EXPIRED'
      | 'TOO_MANY_ATTEMPTS'
      | 'NO_ACTIVE_CODE',
  ) {
    super(message)
    this.name = 'OtpError'
  }
}

/** How long to wait before the user may request another code, in seconds. */
export interface CooldownInfo {
  retryAfterSeconds: number
}

export async function getOtpCooldown(phone: string): Promise<CooldownInfo | null> {
  const active = await db.otp.findFirst({
    where: { phone, consumedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true },
  })

  if (!active) return null

  // Inside the resend window: block. Once the window passes but the code is
  // still live, allow an early resend so a user who did not receive it is not
  // stuck until the TTL expires.
  const elapsed = (Date.now() - active.createdAt.getTime()) / 1000
  if (elapsed >= RESEND_COOLDOWN_SECONDS) return null

  return { retryAfterSeconds: Math.max(1, Math.ceil(RESEND_COOLDOWN_SECONDS - elapsed)) }
}

/**
 * Issues and delivers a one-time password.
 *
 * `ipHash` is passed in rather than read from `next/headers` so this module has
 * no request-context coupling and can be driven directly from tests and scripts.
 *
 * Three independent limits guard against OTP abuse, because each blocks a
 * different attack:
 *   - per phone per hour  -> stops one number from burning SMS credits
 *   - per IP per hour/day -> stops one attacker from spraying many numbers
 *   - resend cooldown     -> stops accidental or scripted re-sends of the same
 *                            number within seconds of each other
 */
export async function requestOtp(
  rawPhone: string,
  purpose: VerificationPurpose,
  ipHash: string | null = null,
): Promise<{ phone: string; expiresInSeconds: number; delivered: boolean }> {
  const phone = normalizeIndianPhone(rawPhone)

  if (
    env.VERCEL_ENV === 'preview' &&
    env.PREVIEW_MOCK_SMS === 'true' &&
    env.SMS_PROVIDER === 'mock'
  ) {
    const allowedPhones = new Set(
      (env.PREVIEW_DEMO_PHONES ?? '')
        .split(',')
        .map((allowedPhone) => allowedPhone.trim())
        .filter(Boolean),
    )
    if (!allowedPhones.has(phone)) {
      throw ApiError.forbidden('This Preview accepts only the supplied demo phone numbers.')
    }
  }

  const settings = await getSettings()

  const resend = await getOtpCooldown(phone)
  if (resend) {
    throw new OtpError(
      `Please wait ${resend.retryAfterSeconds}s before requesting another code.`,
      'RATE_LIMITED',
    )
  }

  const perPhone = await consumeRateLimit(
    rateLimitKeys.otpSendPhone(phone),
    settings.otpMaxSendsPerHourPerPhone,
    rateLimitWindows.hour,
  )
  if (!perPhone.allowed) {
    throw new OtpError('Too many verification codes requested. Try again later.', 'RATE_LIMITED')
  }

  if (ipHash) {
    const perIpHour = await consumeRateLimit(
      rateLimitKeys.otpSendIpHour(ipHash),
      settings.otpMaxSendsPerHourPerIp,
      rateLimitWindows.hour,
    )
    if (!perIpHour.allowed) {
      throw new OtpError('Too many verification codes requested. Try again later.', 'RATE_LIMITED')
    }

    const perIpDay = await consumeRateLimit(
      rateLimitKeys.otpSendIpDay(ipHash),
      settings.otpMaxSendsPerDayPerIp,
      rateLimitWindows.day,
    )
    if (!perIpDay.allowed) {
      throw new OtpError('Too many verification codes requested. Try again later.', 'RATE_LIMITED')
    }
  }

  // Supersede any earlier unconsumed code for this phone+purpose so only the
  // newest one can ever be redeemed.
  await db.otp.updateMany({
    where: { phone, purpose: purpose as OtpPurpose, consumedAt: null },
    data: { consumedAt: new Date() },
  })

  const code = generateOtp()
  const expiresAt = new Date(Date.now() + settings.otpTtlSeconds * 1000)

  const otp = await db.otp.create({
    data: {
      phone,
      purpose: purpose as OtpPurpose,
      codeHash: hashOtp(phone, purpose, code),
      ipHash,
      expiresAt,
    },
    select: { id: true },
  })

  const { delivered } = await deliverOtp({ otpId: otp.id, to: phone, code, purpose })

  if (!delivered) {
    // Do not leave a live code behind that the user never received.
    await db.otp.update({ where: { id: otp.id }, data: { consumedAt: new Date() } })
    throw new OtpError(
      'We could not send a verification code right now. Please try again.',
      'DELIVERY_FAILED',
    )
  }

  logger.info('OTP issued', { purpose, ipHashPresent: Boolean(ipHash) })

  return { phone, expiresInSeconds: settings.otpTtlSeconds, delivered: true }
}

export interface VerifiedOtp {
  otpId: string
  phone: string
  purpose: VerificationPurpose
  /**
   * Proof of redemption, to be presented to `registerAccount` / `resetPin`.
   * Signed and short-lived; see `issueVerificationToken`.
   */
  verificationToken: string
}

/**
 * Verifies a code and consumes it.
 *
 * Consuming is done with a conditional `updateMany` on `consumedAt IS NULL`, and
 * the affected row count is what decides the outcome. Two requests redeeming the
 * same valid code at the same instant would both pass a read-then-write check,
 * so the single-use guarantee is enforced by the database instead of by the
 * order in which two concurrent handlers happen to run.
 *
 * The attempt counter is likewise incremented in a single atomic statement, and
 * the limit is decided from the value Postgres returns — never from a value read
 * beforehand, which two concurrent wrong guesses could both consider "under the
 * limit".
 */
export async function verifyOtp(
  rawPhone: string,
  purpose: VerificationPurpose,
  code: string,
): Promise<VerifiedOtp> {
  const phone = normalizeIndianPhone(rawPhone)
  const settings = await getSettings()

  if (!/^\d{6}$/.test(code)) {
    throw new OtpError('Enter the 6-digit code', 'INVALID_CODE')
  }

  const otp = await db.otp.findFirst({
    where: { phone, purpose: purpose as OtpPurpose, consumedAt: null },
    orderBy: { createdAt: 'desc' },
    select: { id: true, codeHash: true, expiresAt: true },
  })

  if (!otp) throw new OtpError('Request a new verification code.', 'NO_ACTIVE_CODE')

  if (otp.expiresAt.getTime() <= Date.now()) {
    throw new OtpError('That code has expired. Request a new one.', 'EXPIRED')
  }

  if (!verifyOtpHash(phone, purpose, code, otp.codeHash)) {
    // `SET attempts = attempts + 1 RETURNING attempts` is a single atomic
    // read-modify-write, so the returned value includes any concurrent
    // increments that committed before it.
    const updated = await db.otp.update({
      where: { id: otp.id },
      data: { attempts: { increment: 1 } },
      select: { attempts: true },
    })
    const remaining = settings.otpMaxVerifyAttempts - updated.attempts
    if (remaining <= 0) {
      await db.otp.update({ where: { id: otp.id }, data: { consumedAt: new Date() } })
      throw new OtpError('Too many incorrect attempts. Request a new code.', 'TOO_MANY_ATTEMPTS')
    }
    throw new OtpError(
      `Incorrect code. ${remaining} attempt${remaining === 1 ? '' : 's'} left.`,
      'INVALID_CODE',
    )
  }

  const consumedAt = new Date()
  const claimed = await db.otp.updateMany({
    where: { id: otp.id, consumedAt: null },
    data: { consumedAt },
  })

  if (claimed.count === 0) {
    throw new OtpError('Request a new verification code.', 'NO_ACTIVE_CODE')
  }

  return {
    otpId: otp.id,
    phone,
    purpose,
    verificationToken: issueVerificationToken({ phone, purpose, otpId: otp.id }),
  }
}

/** Housekeeping: removes codes that expired long ago. */
export async function sweepExpiredOtps(): Promise<number> {
  const cutoff = new Date(Date.now() - 86_400_000)
  const result = await db.otp.deleteMany({
    where: { OR: [{ expiresAt: { lt: cutoff } }, { consumedAt: { lt: cutoff } }] },
  })
  return result.count
}