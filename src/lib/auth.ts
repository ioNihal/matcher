import 'server-only'
import { db } from './db'
import { hashPin, isValidPinFormat, readVerificationToken, verifyPin } from './crypto'
import { normalizeIndianPhone, phoneLastTwo } from './phone'
import { getSettings } from './settings'
import { consumeRateLimit, rateLimitKeys, rateLimitWindows } from './rate-limit'
import { logger } from './logger'
import { ApiError } from './api'
import { AccountLockedError } from './session'

export interface RegisterInput {
  phone: string
  pin: string
  ageConfirmed: boolean
  termsAccepted: boolean
  privacyAccepted: boolean
  /** Proof of a redeemed REGISTER OTP, from `verifyOtp`. */
  verificationToken: string
}

export interface LoginInput {
  phone: string
  pin: string
}

function assertVerified(
  verificationToken: string,
  phone: string,
  purpose: 'REGISTER' | 'RESET_PIN',
): void {
  const claims = readVerificationToken(verificationToken, phone, purpose)
  if (!claims) {
    // Without this, the OTP step would be decorative: anyone who knew a phone
    // number could call this function directly and create an account.
    throw ApiError.badRequest('Verify your mobile number first.', 'OTP_NOT_VERIFIED')
  }
}

function assertPinFormat(pin: string): void {
  if (!isValidPinFormat(pin)) {
    throw ApiError.badRequest('Your PIN must be exactly 4 digits.', 'INVALID_PIN')
  }
}

/**
 * Creates an account after a REGISTER OTP has been verified.
 *
 * Runs in one transaction so the user row and the backfill that links
 * previously-submitted crushes to this new number either both commit or neither
 * does.
 */
export async function registerAccount(input: RegisterInput): Promise<{ userId: string }> {
  const phone = normalizeIndianPhone(input.phone)

  assertVerified(input.verificationToken, phone, 'REGISTER')

  if (!input.ageConfirmed) {
    throw ApiError.badRequest('You must confirm you are 18 or older.', 'AGE_GATE')
  }
  if (!input.termsAccepted || !input.privacyAccepted) {
    throw ApiError.badRequest('You must accept the Terms and Privacy Policy.', 'CONSENT')
  }

  assertPinFormat(input.pin)

  const pinHash = await hashPin(input.pin)
  const now = new Date()

  try {
    const user = await db.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          phone,
          phoneLast2: phoneLastTwo(phone),
          pinHash,
          ageVerifiedAt: now,
          termsAcceptedAt: now,
          privacyAcceptedAt: now,
          lastLoginAt: now,
        },
        select: { id: true },
      })

      // Any crush submitted against this number before the person registered
      // now resolves to a real user id, which keeps administrative reporting
      // accurate. Matching never depends on this link.
      await tx.crush.updateMany({
        where: { targetPhone: phone, targetUserId: null },
        data: { targetUserId: created.id },
      })

      return created
    })

    logger.info('Account registered', { userId: user.id })
    return { userId: user.id }
  } catch (error) {
    if (isUniqueViolation(error)) {
      // The number already has an account. Say nothing about whether it exists
      // beyond what the user already knows, and point them at login/reset.
      throw ApiError.conflict(
        'An account with this number already exists. Try signing in instead.',
        'PHONE_TAKEN',
      )
    }
    throw error
  }
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  )
}

/**
 * Verifies a PIN and clears any lockout.
 *
 * A wrong PIN is indistinguishable from a non-existent number: both return the
 * same generic error, so the endpoint cannot be used to enumerate which mobile
 * numbers have accounts.
 *
 * `ipHash` is passed in rather than read from `next/headers` so this module has
 * no request-context coupling and can be driven directly from tests and scripts.
 * Pass `null` to skip the per-IP limit entirely — appropriate for scripts, not
 * for the public login route.
 */
export async function authenticateWithPin(
  input: LoginInput,
  ipHash: string | null = null,
): Promise<{ userId: string }> {
  const phone = normalizeIndianPhone(input.phone)
  const settings = await getSettings()

  assertPinFormat(input.pin)

  if (ipHash) {
    const perIp = await consumeRateLimit(
      rateLimitKeys.loginIpHour(ipHash),
      20,
      rateLimitWindows.hour,
    )
    if (!perIp.allowed) {
      throw ApiError.tooManyRequests('Too many sign-in attempts. Try again later.', 3600)
    }
  }

  const user = await db.user.findUnique({
    where: { phone },
    select: {
      id: true,
      pinHash: true,
      status: true,
      failedLogins: true,
      lockedUntil: true,
    },
  })

  const genericFailure = ApiError.unauthorized('Incorrect mobile number or PIN.')

  if (!user) {
    // Spend comparable time on a missing account so response latency does not
    // reveal whether the number is registered.
    await verifyPin(input.pin, DUMMY_PIN_HASH)
    throw genericFailure
  }

  if (user.status === 'BLOCKED') {
    throw ApiError.forbidden('This account has been suspended.')
  }

  if (user.status === 'DELETED') {
    throw genericFailure
  }

  if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
    throw new AccountLockedError(user.lockedUntil)
  }

  const valid = await verifyPin(input.pin, user.pinHash)

  if (!valid) {
    const attempts = user.failedLogins + 1
    const shouldLock = attempts >= settings.loginMaxFailedAttempts

    await db.user.update({
      where: { id: user.id },
      data: {
        failedLogins: shouldLock ? 0 : attempts,
        lockedUntil: shouldLock
          ? new Date(Date.now() + settings.loginLockMinutes * 60_000)
          : null,
      },
    })

    logger.warn('Failed sign-in', { userId: user.id, locked: shouldLock })
    throw genericFailure
  }

  await db.user.update({
    where: { id: user.id },
    data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() },
  })

  return { userId: user.id }
}

/**
 * Replaces a PIN after an OTP has been verified.
 *
 * Revokes every session so a PIN reset also evicts anyone who was already signed
 * in on the old PIN.
 */
export async function resetPin(input: {
  phone: string
  newPin: string
  /** Proof of a redeemed RESET_PIN OTP, from `verifyOtp`. */
  verificationToken: string
}): Promise<void> {
  const phone = normalizeIndianPhone(input.phone)

  assertVerified(input.verificationToken, phone, 'RESET_PIN')
  assertPinFormat(input.newPin)

  const pinHash = await hashPin(input.newPin)

  const user = await db.user.findUnique({
    where: { phone },
    select: { id: true, status: true },
  })

  if (!user || user.status === 'DELETED') {
    throw ApiError.badRequest('No account found for that number.', 'NO_ACCOUNT')
  }
  if (user.status === 'BLOCKED') {
    throw ApiError.forbidden('This account has been suspended.')
  }

  const now = new Date()

  await db.$transaction([
    db.user.update({
      where: { id: user.id },
      data: { pinHash, failedLogins: 0, lockedUntil: null },
    }),
    db.session.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: now },
    }),
  ])

  logger.info('PIN reset; all sessions revoked', { userId: user.id })
}

/**
 * A genuine argon2id hash of a value nobody will ever submit.
 *
 * Verifying against it makes a sign-in attempt against an unregistered number
 * take the same ~50ms as a real one, so response latency cannot be used to
 * enumerate which numbers have accounts. It must be a structurally valid hash —
 * a malformed one would be rejected instantly and defeat the entire purpose.
 */
const DUMMY_PIN_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$TZdLb719tZBjl5A/Z9g3eQ$+ZxP5Ni8rjIfFQFzrLs2HLAFwo4wARBQg9+fGtpNVNY'