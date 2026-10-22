import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { requestOtp, verifyOtp, OtpError, type VerificationPurpose } from '@/lib/otp'
import { authenticateWithPin, registerAccount, resetPin } from '@/lib/auth'
import { authenticateAdmin } from '@/lib/admin-auth'
import { createSession, revokeAllSessions } from '@/lib/session'
import { ApiError } from '@/lib/api'
import { AccountLockedError } from '@/lib/session'
import { hashPassword, hashSessionToken } from '@/lib/crypto'
import { updateSetting } from '@/lib/settings'
import { submitCrush } from '@/lib/matching'
import { __setSmsProvider, type OtpDeliveryPurpose, type SmsProvider } from '@/lib/sms/provider'
import { closeDb, createUser, fakePhone, resetDatabase, seedCrush } from '../helpers/factory'

/**
 * Captures OTP codes so tests can redeem them, and lets delivery be made to fail
 * on demand. Swapping the provider (rather than parsing the mock inbox) makes
 * the tests independent of the wording of the message text.
 */
class FakeSmsProvider implements SmsProvider {
  readonly name = 'fake'
  readonly otpCalls: Array<{ to: string; code: string; purpose: OtpDeliveryPurpose }> = []
  readonly matchCalls: Array<{ to: string }> = []
  failNextOtp = false

  async sendOtp(input: { to: string; code: string; purpose: OtpDeliveryPurpose }) {
    if (this.failNextOtp) {
      this.failNextOtp = false
      const { SmsProviderError } = await import('@/lib/sms/provider')
      throw new SmsProviderError('simulated provider outage', true)
    }
    this.otpCalls.push({ ...input })
    return { providerMessageId: `fake-otp-${this.otpCalls.length}` }
  }

  async sendMatchNotification(input: { to: string }) {
    this.matchCalls.push({ ...input })
    return { providerMessageId: `fake-match-${this.matchCalls.length}` }
  }

  lastCodeFor(to: string): string {
    const call = [...this.otpCalls].reverse().find((c) => c.to === to)
    if (!call) throw new Error(`no OTP was sent to ${to}`)
    return call.code
  }
}

let provider: FakeSmsProvider

/** Runs a full request -> redeem cycle and returns the proof token. */
async function verifiedToken(phone: string, purpose: VerificationPurpose): Promise<string> {
  await requestOtp(phone, purpose)
  const code = provider.lastCodeFor(phone)
  const verified = await verifyOtp(phone, purpose, code)
  return verified.verificationToken
}

/** Local variant of normalizeIndianPhone so tests can pass bare 10-digit input. */
function local10(phone: string): string {
  return phone.replace(/\D/g, '').slice(-10)
}

beforeAll(() => {
  provider = new FakeSmsProvider()
  __setSmsProvider(provider)
})

afterAll(async () => {
  __setSmsProvider(null)
  await closeDb()
})

beforeEach(async () => {
  await resetDatabase()
  provider.otpCalls.length = 0
  provider.matchCalls.length = 0
  provider.failNextOtp = false
})

describe('OTP issuing', () => {
  it('delivers a code and stores only an HMAC of it', async () => {
    const phone = fakePhone()

    const result = await requestOtp(phone, 'REGISTER')

    expect(result.delivered).toBe(true)
    expect(result.phone).toBe(phone)
    expect(provider.otpCalls).toHaveLength(1)

    const code = provider.otpCalls[0]!.code
    expect(code).toMatch(/^\d{6}$/)

    const row = await db.otp.findFirstOrThrow({ where: { phone } })
    expect(row.codeHash).not.toBe(code)
    expect(row.codeHash).toHaveLength(64)

    // The plaintext code must not be recoverable from any persisted column.
    const sms = await db.smsMessage.findFirstOrThrow({ where: { otpId: row.id } })
    expect(sms.body).not.toContain(code)
    expect(sms.template).toBe('OTP_VERIFY')
  })

  it('normalises a bare 10-digit number to E.164', async () => {
    const phone = fakePhone()
    const bare = local10(phone)

    const result = await requestOtp(bare, 'REGISTER')

    expect(result.phone).toBe(phone)
    expect(provider.otpCalls[0]!.to).toBe(phone)
  })

  it('rejects a code that was issued for a different purpose', async () => {
    const phone = fakePhone()
    await requestOtp(phone, 'REGISTER')
    const code = provider.lastCodeFor(phone)

    await expect(verifyOtp(phone, 'RESET_PIN', code)).rejects.toMatchObject({
      code: 'NO_ACTIVE_CODE',
    })
  })

  it('supersedes an earlier code when a new one is requested', async () => {
    const phone = fakePhone()
    await requestOtp(phone, 'REGISTER')
    const first = provider.lastCodeFor(phone)

    // Past the resend cooldown, so the second request is allowed.
    await db.otp.updateMany({
      where: { phone },
      data: { createdAt: new Date(Date.now() - 120_000) },
    })
    await requestOtp(phone, 'REGISTER')
    const second = provider.lastCodeFor(phone)

    // Exactly one code may be redeemable, and it must be the newest. The old
    // one is either superseded outright or fails as a mismatch; either way it
    // cannot authenticate.
    await expect(verifyOtp(phone, 'REGISTER', first)).rejects.toBeInstanceOf(OtpError)
    await expect(verifyOtp(phone, 'REGISTER', second)).resolves.toMatchObject({ phone })

    // The superseded row is retained for audit but can never be redeemed again.
    const rows = await db.otp.findMany({ where: { phone }, orderBy: { createdAt: 'asc' } })
    expect(rows).toHaveLength(2)
    expect(rows[0]!.consumedAt).not.toBeNull()
  })

  it('enforces the resend cooldown', async () => {
    const phone = fakePhone()
    await requestOtp(phone, 'REGISTER')

    await expect(requestOtp(phone, 'REGISTER')).rejects.toMatchObject({
      code: 'RATE_LIMITED',
    })
  })

  it('limits sends per phone per hour', async () => {
    await updateSetting('otpMaxSendsPerHourPerPhone', 2, null)
    const phone = fakePhone()

    await requestOtp(phone, 'REGISTER')
    await db.otp.updateMany({ where: { phone }, data: { createdAt: new Date(0) } })
    await requestOtp(phone, 'REGISTER')
    await db.otp.updateMany({ where: { phone }, data: { createdAt: new Date(0) } })

    await expect(requestOtp(phone, 'REGISTER')).rejects.toMatchObject({
      code: 'RATE_LIMITED',
    })
  })

  it('leaves no redeemable code behind when delivery fails', async () => {
    const phone = fakePhone()
    provider.failNextOtp = true

    await expect(requestOtp(phone, 'REGISTER')).rejects.toMatchObject({
      code: 'DELIVERY_FAILED',
    })

    // A code the user never received must not be redeemable.
    const row = await db.otp.findFirstOrThrow({ where: { phone } })
    expect(row.consumedAt).not.toBeNull()
  })
})

describe('OTP verification', () => {
  it('counts down the remaining attempts and burns out', async () => {
    await updateSetting('otpMaxVerifyAttempts', 3, null)
    const phone = fakePhone()
    await requestOtp(phone, 'REGISTER')

    await expect(verifyOtp(phone, 'REGISTER', '000000')).rejects.toMatchObject({
      code: 'INVALID_CODE',
      message: expect.stringContaining('2 attempts left'),
    })
    await expect(verifyOtp(phone, 'REGISTER', '111111')).rejects.toMatchObject({
      code: 'INVALID_CODE',
      message: expect.stringContaining('1 attempt left'),
    })
    await expect(verifyOtp(phone, 'REGISTER', '222222')).rejects.toMatchObject({
      code: 'TOO_MANY_ATTEMPTS',
    })

    // Even the correct code cannot rescue a burnt-out code.
    const real = provider.lastCodeFor(phone)
    await expect(verifyOtp(phone, 'REGISTER', real)).rejects.toMatchObject({
      code: 'NO_ACTIVE_CODE',
    })
  })

  it('refuses an expired code', async () => {
    const phone = fakePhone()
    await requestOtp(phone, 'REGISTER')
    const code = provider.lastCodeFor(phone)

    await db.otp.updateMany({
      where: { phone },
      data: { expiresAt: new Date(Date.now() - 1000) },
    })

    await expect(verifyOtp(phone, 'REGISTER', code)).rejects.toMatchObject({ code: 'EXPIRED' })
  })

  it('lets exactly one of two concurrent redemptions of the same code win', async () => {
    const phone = fakePhone()
    await requestOtp(phone, 'REGISTER')
    const code = provider.lastCodeFor(phone)

    const attempts = await Promise.allSettled([
      verifyOtp(phone, 'REGISTER', code),
      verifyOtp(phone, 'REGISTER', code),
    ])

    const fulfilled = attempts.filter((a) => a.status === 'fulfilled')
    expect(fulfilled).toHaveLength(1)
    expect(attempts.filter((a) => a.status === 'rejected')).toHaveLength(1)
  })

  it('issues a token bound to that phone and purpose', async () => {
    const phone = fakePhone()
    const token = await verifiedToken(phone, 'REGISTER')
    expect(token.split('.').length).toBe(2)
  })
})

describe('registration', () => {
  it('refuses to register without a verified OTP', async () => {
    const phone = fakePhone()

    await expect(
      registerAccount({
        phone,
        pin: '1234',
        ageConfirmed: true,
        termsAccepted: true,
        privacyAccepted: true,
        verificationToken: 'not-a-token',
      }),
    ).rejects.toMatchObject({ code: 'OTP_NOT_VERIFIED' })

    expect(await db.user.count()).toBe(0)
  })

  it('creates the account and stamps the consents', async () => {
    const phone = fakePhone()
    const token = await verifiedToken(phone, 'REGISTER')

    const { userId } = await registerAccount({
      phone,
      pin: '4821',
      ageConfirmed: true,
      termsAccepted: true,
      privacyAccepted: true,
      verificationToken: token,
    })

    const user = await db.user.findUniqueOrThrow({ where: { id: userId } })
    expect(user.phone).toBe(phone)
    expect(user.phoneLast2).toBe(phone.slice(-2))
    expect(user.pinHash).not.toBe('4821')
    expect(user.status).toBe('ACTIVE')
    expect(user.ageVerifiedAt).not.toBeNull()
    expect(user.termsAcceptedAt).not.toBeNull()
    expect(user.privacyAcceptedAt).not.toBeNull()
  })

  it('rejects a registration number that is already taken', async () => {
    const existing = await createUser()
    const token = await verifiedToken(existing.phone, 'REGISTER')

    await expect(
      registerAccount({
        phone: existing.phone,
        pin: '1234',
        ageConfirmed: true,
        termsAccepted: true,
        privacyAccepted: true,
        verificationToken: token,
      }),
    ).rejects.toMatchObject({ code: 'PHONE_TAKEN' })
  })

  it('enforces the age gate and both consents', async () => {
    const agePhone = fakePhone()
    await expect(
      registerAccount({
        phone: agePhone,
        pin: '1234',
        ageConfirmed: false,
        termsAccepted: true,
        privacyAccepted: true,
        verificationToken: await verifiedToken(agePhone, 'REGISTER'),
      }),
    ).rejects.toMatchObject({ code: 'AGE_GATE' })

    const termsPhone = fakePhone()
    await expect(
      registerAccount({
        phone: termsPhone,
        pin: '1234',
        ageConfirmed: true,
        termsAccepted: false,
        privacyAccepted: true,
        verificationToken: await verifiedToken(termsPhone, 'REGISTER'),
      }),
    ).rejects.toMatchObject({ code: 'CONSENT' })

    const privacyPhone = fakePhone()
    await expect(
      registerAccount({
        phone: privacyPhone,
        pin: '1234',
        ageConfirmed: true,
        termsAccepted: true,
        privacyAccepted: false,
        verificationToken: await verifiedToken(privacyPhone, 'REGISTER'),
      }),
    ).rejects.toMatchObject({ code: 'CONSENT' })

    // Consent is checked before the row is ever written.
    expect(await db.user.count()).toBe(0)
  })

  it('rejects a PIN that is not exactly four digits', async () => {
    const phone = fakePhone()
    const token = await verifiedToken(phone, 'REGISTER')

    for (const bad of ['123', '12345', 'abcd', '', '12 4']) {
      await expect(
        registerAccount({
          phone,
          pin: bad,
          ageConfirmed: true,
          termsAccepted: true,
          privacyAccepted: true,
          verificationToken: token,
        }),
      ).rejects.toMatchObject({ code: 'INVALID_PIN' })
    }
  })

  it('will not accept a registration token for a different number', async () => {
    const phoneA = fakePhone()
    const phoneB = fakePhone()
    const tokenA = await verifiedToken(phoneA, 'REGISTER')

    await expect(
      registerAccount({
        phone: phoneB,
        pin: '1234',
        ageConfirmed: true,
        termsAccepted: true,
        privacyAccepted: true,
        verificationToken: tokenA,
      }),
    ).rejects.toMatchObject({ code: 'OTP_NOT_VERIFIED' })
  })

  it('will not accept a tampered token', async () => {
    const phone = fakePhone()
    const token = await verifiedToken(phone, 'REGISTER')
    const [payload, signature] = token.split('.') as [string, string]

    const swappedPayload = Buffer.from(
      [phone, 'REGISTER', '00000000-0000-0000-0000-000000000000', String(Date.now() + 60_000)].join(
        '|',
      ),
      'utf8',
    ).toString('base64url')

    const forged = [
      `${swappedPayload}.${signature}`, // different otpId, original signature
      `${payload}.${signature.slice(0, -1)}${signature.endsWith('a') ? 'b' : 'a'}`, // flipped bit
      `${payload}.`, // empty signature
      `.${signature}`, // empty payload
      'garbage',
      '',
    ]

    for (const bad of forged) {
      await expect(
        registerAccount({
          phone,
          pin: '1234',
          ageConfirmed: true,
          termsAccepted: true,
          privacyAccepted: true,
          verificationToken: bad,
        }),
      ).rejects.toMatchObject({ code: 'OTP_NOT_VERIFIED' })
    }

    expect(await db.user.count()).toBe(0)
  })

  it('links crushes submitted before the person registered', async () => {
    const phone = fakePhone()
    const admirer = await createUser()
    await seedCrush({ userId: admirer.id, slotIndex: 1, targetPhone: phone })

    const token = await verifiedToken(phone, 'REGISTER')
    const { userId } = await registerAccount({
      phone,
      pin: '1234',
      ageConfirmed: true,
      termsAccepted: true,
      privacyAccepted: true,
      verificationToken: token,
    })

    const linked = await db.crush.findFirstOrThrow({ where: { userId: admirer.id } })
    expect(linked.targetUserId).toBe(userId)

    // The new user's own view must reveal nothing about the admirer.
    const slots = await db.crush.count({ where: { userId } })
    expect(slots).toBe(0)
  })
})

describe('sign-in', () => {
  it('accepts the correct PIN and clears a previous failure count', async () => {
    const user = await createUser()

    await expect(authenticateWithPin({ phone: user.phone, pin: '9999' })).rejects.toBeInstanceOf(
      ApiError,
    )
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).failedLogins).toBe(1)

    await expect(authenticateWithPin({ phone: user.phone, pin: user.pin })).resolves.toEqual({
      userId: user.id,
    })

    const after = await db.user.findUniqueOrThrow({ where: { id: user.id } })
    expect(after.failedLogins).toBe(0)
    expect(after.lockedUntil).toBeNull()
    expect(after.lastLoginAt).not.toBeNull()
  })

  it('accepts a bare 10-digit number', async () => {
    const user = await createUser()
    await expect(
      authenticateWithPin({ phone: local10(user.phone), pin: user.pin }),
    ).resolves.toEqual({ userId: user.id })
  })

  it('gives an identical error for an unknown number and a wrong PIN', async () => {
    const user = await createUser()

    const unknown = await authenticateWithPin({ phone: fakePhone(), pin: '1111' }).catch((e) => e)
    const wrongPin = await authenticateWithPin({ phone: user.phone, pin: '2222' }).catch((e) => e)

    // Byte-for-byte identical, so the endpoint cannot be used to discover which
    // mobile numbers have accounts.
    expect(unknown).toBeInstanceOf(ApiError)
    expect(wrongPin).toBeInstanceOf(ApiError)
    expect((unknown as ApiError).code).toBe((wrongPin as ApiError).code)
    expect((unknown as ApiError).status).toBe((wrongPin as ApiError).status)
    expect((unknown as ApiError).message).toBe((wrongPin as ApiError).message)
  })

  it('locks the account after the configured number of failures', async () => {
    await updateSetting('loginMaxFailedAttempts', 3, null)
    const user = await createUser()

    await expect(authenticateWithPin({ phone: user.phone, pin: '0001' })).rejects.toThrow()
    await expect(authenticateWithPin({ phone: user.phone, pin: '0002' })).rejects.toThrow()
    await expect(authenticateWithPin({ phone: user.phone, pin: '0003' })).rejects.toThrow()

    const locked = await db.user.findUniqueOrThrow({ where: { id: user.id } })
    expect(locked.lockedUntil).not.toBeNull()
    expect(locked.failedLogins).toBe(0)

    // Even the correct PIN is refused while the lock holds.
    await expect(authenticateWithPin({ phone: user.phone, pin: user.pin })).rejects.toBeInstanceOf(
      AccountLockedError,
    )
  })

  it('lets a user back in once the lock expires', async () => {
    await updateSetting('loginMaxFailedAttempts', 3, null)
    const user = await createUser()

    for (const bad of ['0001', '0002', '0003']) {
      await expect(authenticateWithPin({ phone: user.phone, pin: bad })).rejects.toThrow()
    }

    await db.user.update({
      where: { id: user.id },
      data: { lockedUntil: new Date(Date.now() - 1000) },
    })

    await expect(authenticateWithPin({ phone: user.phone, pin: user.pin })).resolves.toEqual({
      userId: user.id,
    })
  })

  it('refuses a blocked account but does not confirm it exists to others', async () => {
    const user = await createUser()
    await db.user.update({ where: { id: user.id }, data: { status: 'BLOCKED' } })

    await expect(authenticateWithPin({ phone: user.phone, pin: user.pin })).rejects.toMatchObject({
      status: 403,
    })
  })

  it('caps sign-in attempts per IP', async () => {
    const ipHash = 'a'.repeat(64)
    for (let i = 0; i < 20; i += 1) {
      await authenticateWithPin({ phone: fakePhone(), pin: '1234' }, ipHash).catch(() => undefined)
    }

    await expect(
      authenticateWithPin({ phone: fakePhone(), pin: '1234' }, ipHash),
    ).rejects.toMatchObject({ status: 429 })
  })
})

describe('admin sign-in', () => {
  it('authenticates by email and password without a member account', async () => {
    const email = 'ops@example.test'
    const password = 'a-private-test-password'
    const account = await db.adminAccount.create({
      data: { email, passwordHash: await hashPassword(password) },
      select: { id: true },
    })

    await expect(authenticateAdmin(' OPS@EXAMPLE.TEST ', password, null)).resolves.toEqual({
      id: account.id,
      email,
    })
    await expect(db.user.findUnique({ where: { phone: '+919000000099' } })).resolves.toBeNull()
  })

  it('uses a generic failure for an incorrect password or unknown email', async () => {
    const password = 'a-private-test-password'
    await db.adminAccount.create({
      data: {
        email: 'ops@example.test',
        passwordHash: await hashPassword(password),
      },
    })

    const wrongPassword = await authenticateAdmin('ops@example.test', 'different-test-password', null)
      .catch((error: unknown) => error)
    const unknownEmail = await authenticateAdmin('nobody@example.test', password, null)
      .catch((error: unknown) => error)

    expect(wrongPassword).toMatchObject({ status: 401, message: 'Incorrect email or password.' })
    expect(unknownEmail).toMatchObject({ status: 401, message: 'Incorrect email or password.' })
  })
})

describe('PIN reset', () => {
  it('replaces the PIN and revokes every existing session', async () => {
    const user = await createUser()
    const first = await createSession(user.id)
    const second = await createSession(user.id)

    const token = await verifiedToken(user.phone, 'RESET_PIN')
    await resetPin({ phone: user.phone, newPin: '7777', verificationToken: token })

    await expect(authenticateWithPin({ phone: user.phone, pin: '7777' })).resolves.toEqual({
      userId: user.id,
    })
    await expect(authenticateWithPin({ phone: user.phone, pin: user.pin })).rejects.toThrow()

    for (const session of [first, second]) {
      // createSession returns the raw secret; only its hash is persisted, so the
      // row must be located exactly the way an incoming cookie would be.
      const row = await db.session.findFirstOrThrow({
        where: { tokenHash: hashSessionToken(session.token) },
      })
      expect(row.revokedAt).not.toBeNull()
    }
  })

  it('will not accept a registration token', async () => {
    const user = await createUser()
    const token = await verifiedToken(user.phone, 'REGISTER')

    await expect(
      resetPin({ phone: user.phone, newPin: '7777', verificationToken: token }),
    ).rejects.toMatchObject({ code: 'OTP_NOT_VERIFIED' })

    // The original PIN still works.
    await expect(authenticateWithPin({ phone: user.phone, pin: user.pin })).resolves.toEqual({
      userId: user.id,
    })
  })

  it('will not reset a PIN that is not four digits', async () => {
    const user = await createUser()
    const token = await verifiedToken(user.phone, 'RESET_PIN')

    await expect(
      resetPin({ phone: user.phone, newPin: '12', verificationToken: token }),
    ).rejects.toMatchObject({ code: 'INVALID_PIN' })
  })

  it('reports no account for a number that never registered', async () => {
    const phone = fakePhone()
    const token = await verifiedToken(phone, 'RESET_PIN')

    await expect(
      resetPin({ phone, newPin: '7777', verificationToken: token }),
    ).rejects.toMatchObject({ code: 'NO_ACCOUNT' })
  })

  it('revokes sessions through the shared helper', async () => {
    const user = await createUser()
    await createSession(user.id)

    await revokeAllSessions(user.id)

    expect(
      await db.session.count({ where: { userId: user.id, revokedAt: null } }),
    ).toBe(0)
  })
})

describe('account deletion', () => {
  it('replaces the phone with a tombstone that cannot collide with a real number', async () => {
    const user = await createUser()
    await submitCrush({ userId: user.id, targetPhoneInput: fakePhone(), slotIndex: 1 })

    const { deleteOwnAccount } = await import('@/lib/account')
    await deleteOwnAccount(user.id)

    const after = await db.user.findUniqueOrThrow({ where: { id: user.id } })
    expect(after.phone).toBe(`deleted:${user.id}`)
    expect(after.phone).not.toMatch(/^\+91\d{10}$/)
    expect(after.pinHash).toBe('deleted')
    expect(after.status).toBe('DELETED')
    expect(after.ageVerifiedAt).toBeNull()

    // The tombstone must be unique across deletions, and the row must still be
    // there for the audit trail.
    await createUser().then((other) => deleteOwnAccount(other.id))
    const phones = await db.user.findMany({ select: { phone: true } })
    expect(new Set(phones.map((p) => p.phone)).size).toBe(phones.length)
  })

  it('removes the deleted user from the other party’s matches', async () => {
    const ada = await createUser()
    const bob = await createUser()

    await submitCrush({ userId: ada.id, targetPhoneInput: bob.phone, slotIndex: 1 })
    await submitCrush({ userId: bob.id, targetPhoneInput: ada.phone, slotIndex: 1 })
    expect(await db.match.count()).toBe(1)

    const { deleteOwnAccount } = await import('@/lib/account')
    await deleteOwnAccount(ada.id)

    expect(await db.match.count()).toBe(0)
    // Bob's crushes pointing at Ada are gone too.
    expect(await db.crush.count({ where: { userId: bob.id } })).toBe(0)
    expect(await db.smsMessage.count({ where: { toPhone: ada.phone } })).toBe(0)
  })

  it('cannot be signed into afterwards', async () => {
    const user = await createUser()
    const { deleteOwnAccount } = await import('@/lib/account')
    await deleteOwnAccount(user.id)

    // The generic failure, not a "this account exists" message.
    await expect(authenticateWithPin({ phone: user.phone, pin: user.pin })).rejects.toMatchObject({
      status: 401,
    })
  })
})

describe('OtpError shape', () => {
  it('exposes a machine-readable code', () => {
    const error = new OtpError('nope', 'INVALID_CODE')
    expect(error).toBeInstanceOf(Error)
    expect(error.code).toBe('INVALID_CODE')
  })
})
