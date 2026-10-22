import 'server-only'
import { Prisma } from '@/generated/prisma/client'
import { db } from './db'

export interface RateLimitResult {
  allowed: boolean
  /** Attempts recorded in the current window, including this one. */
  count: number
  limit: number
  remaining: number
  /** When the current window rolls over. */
  resetAt: Date
}

interface CountRow {
  count: number
  windowStart: Date
  expiresAt: Date
}

/**
 * Fixed-window counter, atomic and database-backed.
 *
 * A single upsert both reads and increments, so two concurrent requests can
 * never both read `count = 0` and both be allowed. Deliberately not Redis:
 * Postgres is already a hard dependency, and the extra moving part would buy
 * nothing at this traffic level.
 *
 * The window starts when the counter is first created and rolls over once
 * `expiresAt` passes, rather than sliding, so the keyspace stays bounded and
 * old rows can be swept.
 */
export async function consumeRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<RateLimitResult> {
  const rows = await db.$queryRaw<CountRow[]>(
    Prisma.sql`
      INSERT INTO rate_limits ("key", "windowStart", "count", "expiresAt")
      VALUES (
        ${key},
        now(),
        1,
        now() + make_interval(secs => ${windowSeconds})
      )
      ON CONFLICT ("key") DO UPDATE SET
        "count" = CASE
          WHEN rate_limits."expiresAt" <= now() THEN 1
          ELSE rate_limits."count" + 1
        END,
        "windowStart" = CASE
          WHEN rate_limits."expiresAt" <= now() THEN now()
          ELSE rate_limits."windowStart"
        END,
        "expiresAt" = CASE
          WHEN rate_limits."expiresAt" <= now() THEN now() + make_interval(secs => ${windowSeconds})
          ELSE rate_limits."expiresAt"
        END
      RETURNING "count", "windowStart", "expiresAt"
    `,
  )

  const row = rows[0]
  /* c8 ignore next */
  if (!row) throw new Error('Rate limit upsert returned no row')

  return {
    allowed: row.count <= limit,
    count: row.count,
    limit,
    remaining: Math.max(0, limit - row.count),
    resetAt: row.expiresAt,
  }
}

/** Reads the current window without incrementing it. */
export async function peekRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<RateLimitResult> {
  const rows = await db.$queryRaw<CountRow[]>(
    Prisma.sql`
      SELECT
        COALESCE("count", 0)::int AS "count",
        COALESCE("windowStart", now()) AS "windowStart",
        COALESCE("expiresAt", now() + make_interval(secs => ${windowSeconds})) AS "expiresAt"
      FROM rate_limits
      WHERE "key" = ${key}
    `,
  )

  const row = rows[0]
  const now = Date.now()

  if (!row || row.expiresAt.getTime() <= now) {
    return {
      allowed: true,
      count: 0,
      limit,
      remaining: limit,
      resetAt: new Date(now + windowSeconds * 1000),
    }
  }

  return {
    allowed: row.count < limit,
    count: row.count,
    limit,
    remaining: Math.max(0, limit - row.count),
    resetAt: row.expiresAt,
  }
}

/**
 * Asserts a limit, throwing `RateLimitExceededError` when it is hit.
 *
 * Use this for guards that must stop the request dead; use `consumeRateLimit`
 * directly when you need to branch on the result (for example, to return a
 * friendlier error that does not reveal whether an account exists).
 */
export async function assertRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<RateLimitResult> {
  const result = await consumeRateLimit(key, limit, windowSeconds)
  if (!result.allowed) throw new RateLimitExceededError(result)
  return result
}

export class RateLimitExceededError extends Error {
  readonly retryAfterSeconds: number

  constructor(result: RateLimitResult) {
    super('Too many requests. Please try again later.')
    this.name = 'RateLimitExceededError'
    this.retryAfterSeconds = Math.max(
      1,
      Math.ceil((result.resetAt.getTime() - Date.now()) / 1000),
    )
  }
}

// ---------------------------------------------------------------------------
// Key builders
//
// Namespacing keeps unrelated limits from colliding even when the suffix looks
// identical, e.g. two different phone numbers both producing the same last 4
// digits of some other identifier.
// ---------------------------------------------------------------------------

const HOUR = 3600
const DAY = 86_400

export const rateLimitKeys = {
  otpSendPhone: (phone: string) => `otp:send:phone:${phone}`,
  otpSendIpHour: (ipHash: string) => `otp:send:ip:h:${ipHash}`,
  otpSendIpDay: (ipHash: string) => `otp:send:ip:d:${ipHash}`,
  otpVerify: (otpId: string) => `otp:verify:${otpId}`,
  loginIpHour: (ipHash: string) => `login:ip:h:${ipHash}`,
  loginAccount: (phone: string) => `login:acct:${phone}`,
  adminLoginIp: (ipHash: string) => `admin:login:ip:${ipHash}`,
  adminLoginEmail: (emailHash: string) => `admin:login:email:${emailHash}`,
  crushUserDay: (userId: string) => `crush:user:d:${userId}`,
  crushIpDay: (ipHash: string) => `crush:ip:d:${ipHash}`,
  accountDeleteDay: (userId: string) => `account:delete:d:${userId}`,
} as const

export const rateLimitWindows = {
  hour: HOUR,
  day: DAY,
} as const

/** Removes expired rows. Intended for a daily maintenance cron. */
export async function sweepExpiredRateLimits(): Promise<number> {
  const result = await db.$executeRaw(
    Prisma.sql`DELETE FROM rate_limits WHERE "expiresAt" <= now()`,
  )
  return result
}