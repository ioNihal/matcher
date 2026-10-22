import 'server-only'
import { createHmac } from 'node:crypto'
import { ApiError } from './api'
import { db } from './db'
import { hashPassword, verifyPassword } from './crypto'
import { consumeRateLimit, rateLimitKeys, rateLimitWindows } from './rate-limit'
import { env } from './env'

const DUMMY_PASSWORD_HASH = hashPassword('not-a-valid-admin-password')
const ADMIN_LOGIN_LIMIT = 10

export async function authenticateAdmin(
  rawEmail: string,
  password: string,
  ipHash: string | null,
): Promise<{ id: string; email: string }> {
  const email = rawEmail.trim().toLowerCase()
  const emailHash = createHmac('sha256', env.SESSION_SECRET).update(email).digest('hex')
  const limits = await Promise.all([
    consumeRateLimit(rateLimitKeys.adminLoginEmail(emailHash), ADMIN_LOGIN_LIMIT, rateLimitWindows.hour),
    ...(ipHash
      ? [consumeRateLimit(rateLimitKeys.adminLoginIp(ipHash), ADMIN_LOGIN_LIMIT, rateLimitWindows.hour)]
      : []),
  ])

  if (limits.some((limit) => !limit.allowed)) {
    throw ApiError.tooManyRequests('Too many sign-in attempts. Try again later.', 3600)
  }

  const admin = await db.adminAccount.findUnique({
    where: { email },
    select: { id: true, email: true, passwordHash: true, active: true },
  })
  const passwordHash = admin?.passwordHash ?? (await DUMMY_PASSWORD_HASH)
  const valid = await verifyPassword(password, passwordHash)

  if (!admin || !admin.active || !valid) {
    throw ApiError.unauthorized('Incorrect email or password.')
  }

  await db.adminAccount.update({ where: { id: admin.id }, data: { lastLoginAt: new Date() } })
  return { id: admin.id, email: admin.email }
}