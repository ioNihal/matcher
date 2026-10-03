import 'server-only'
import { cookies } from 'next/headers'
import { db } from './db'
import { generateSessionToken, hashSessionToken } from './crypto'
import { getSettings } from './settings'
import { logger } from './logger'

export const SESSION_COOKIE_NAME = 'fmc_session'

/** Refresh `lastUsedAt`/expiry at most this often, to avoid a write per request. */
const TOUCH_INTERVAL_MS = 15 * 60 * 1000

export interface AuthenticatedUser {
  id: string
  phone: string
  isAdmin: boolean
  sessionId: string
}

export class NotAuthenticatedError extends Error {
  constructor(message = 'Please sign in to continue') {
    super(message)
    this.name = 'NotAuthenticatedError'
  }
}

export class AccountLockedError extends Error {
  constructor(readonly until: Date) {
    super('Too many failed attempts. Try again later.')
    this.name = 'AccountLockedError'
  }
}

/**
 * Request metadata for a session, captured by the route handler.
 *
 * Passed in rather than read from `next/headers` here, so this module has no
 * request-context coupling and can be driven from tests and scripts. `next/headers`
 * throws outright when called outside a request scope, which would make sessions
 * impossible to create outside an HTTP request.
 */
export interface SessionRequestContext {
  ipHash: string | null
  userAgent: string | null
}

export async function createSession(
  userId: string,
  context: SessionRequestContext = { ipHash: null, userAgent: null },
): Promise<{ token: string; expiresAt: Date }> {
  const settings = await getSettings()
  const token = generateSessionToken()
  const expiresAt = new Date(Date.now() + settings.sessionTtlDays * 86_400_000)

  await db.session.create({
    data: {
      userId,
      tokenHash: hashSessionToken(token),
      expiresAt,
      ipHash: context.ipHash,
      userAgent: context.userAgent?.slice(0, 300) ?? null,
    },
  })

  // Cap concurrent sessions per user; drop the oldest rather than the newest so
  // that a user who just signed in is never logged out by their own action.
  const ttlMs = settings.sessionTtlDays * 86_400_000
  const stale = await db.session.findMany({
    where: { userId, revokedAt: null, expiresAt: { gt: new Date(Date.now() - ttlMs) } },
    orderBy: { createdAt: 'desc' },
    skip: settings.sessionMaxPerUser,
    select: { id: true },
  })
  if (stale.length > 0) {
    await db.session.updateMany({
      where: { id: { in: stale.map((s) => s.id) } },
      data: { revokedAt: new Date() },
    })
  }

  return { token, expiresAt }
}

export async function setSessionCookie(token: string, expiresAt: Date): Promise<void> {
  const cookieStore = await cookies()
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    expires: expiresAt,
  })
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies()
  cookieStore.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  })
}

/**
 * Resolves the current session against the database.
 *
 * The cookie value is never trusted on its own — it is hashed and looked up, and
 * the user row is re-read every time so that blocking or deleting an account
 * takes effect immediately rather than at token expiry. `proxy.ts` only performs
 * a cookie-presence redirect; this function is the actual security boundary.
 */
export async function getAuthenticatedUser(): Promise<AuthenticatedUser | null> {
  const cookieStore = await cookies()
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value
  if (!token) return null

  const session = await db.session.findUnique({
    where: { tokenHash: hashSessionToken(token) },
    include: { user: { select: { id: true, phone: true, isAdmin: true, status: true } } },
  })

  if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now()) return null
  if (session.user.status !== 'ACTIVE') return null

  if (Date.now() - session.lastUsedAt.getTime() > TOUCH_INTERVAL_MS) {
    const settings = await getSettings()
    await db.session
      .update({
        where: { id: session.id },
        data: {
          lastUsedAt: new Date(),
          expiresAt: new Date(Date.now() + settings.sessionTtlDays * 86_400_000),
        },
      })
      .catch((error: unknown) => {
        // Sliding expiry is best-effort; never fail a valid request over it.
        logger.warn('Session touch failed', { sessionId: session.id, error })
      })
  }

  return {
    id: session.user.id,
    phone: session.user.phone,
    isAdmin: session.user.isAdmin,
    sessionId: session.id,
  }
}

export async function requireUser(): Promise<AuthenticatedUser> {
  const user = await getAuthenticatedUser()
  if (!user) throw new NotAuthenticatedError()
  return user
}

export async function requireAdmin(): Promise<AuthenticatedUser> {
  const user = await requireUser()
  if (!user.isAdmin) throw new NotAuthenticatedError('Administrator access required')
  return user
}

export async function revokeCurrentSession(): Promise<void> {
  const cookieStore = await cookies()
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value
  if (!token) return

  await db.session.updateMany({
    where: { tokenHash: hashSessionToken(token), revokedAt: null },
    data: { revokedAt: new Date() },
  })
}

export async function revokeAllSessions(userId: string): Promise<number> {
  const result = await db.session.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  })
  return result.count
}

export interface SessionSummary {
  id: string
  userAgent: string | null
  createdAt: Date
  lastUsedAt: Date
  expiresAt: Date
  isCurrent: boolean
}

export async function listUserSessions(
  userId: string,
  currentSessionId: string,
): Promise<SessionSummary[]> {
  const rows = await db.session.findMany({
    where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { lastUsedAt: 'desc' },
    select: { id: true, userAgent: true, createdAt: true, lastUsedAt: true, expiresAt: true },
  })

  return rows.map((row) => ({
    ...row,
    userAgent: describeUserAgent(row.userAgent),
    isCurrent: row.id === currentSessionId,
  }))
}

/** Coarse device description. Raw user agents are long and mostly noise. */
function describeUserAgent(userAgent: string | null): string | null {
  if (!userAgent) return 'Unknown device'
  const ua = userAgent.toLowerCase()
  const os = /android/.test(ua)
    ? 'Android'
    : /iphone|ipad|ipod/.test(ua)
      ? 'iOS'
      : /windows/.test(ua)
        ? 'Windows'
        : /mac os/.test(ua)
          ? 'macOS'
          : /linux/.test(ua)
            ? 'Linux'
            : 'Unknown OS'
  const browser = /edg\//.test(ua)
    ? 'Edge'
    : /chrome|crios/.test(ua)
      ? 'Chrome'
      : /firefox|fxios/.test(ua)
        ? 'Firefox'
        : /safari/.test(ua)
          ? 'Safari'
          : 'Unknown browser'
  return `${browser} on ${os}`
}