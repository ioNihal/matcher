import 'server-only'
import { cookies } from 'next/headers'
import { db } from './db'
import { generateSessionToken, hashSessionToken } from './crypto'
import { NotAuthenticatedError, type SessionRequestContext } from './session'

export const ADMIN_SESSION_COOKIE_NAME = 'fmc_admin_session'
const ADMIN_SESSION_TTL_HOURS = 12

export interface AuthenticatedAdmin {
  id: string
  email: string
  sessionId: string
}

export async function createAdminSession(
  adminId: string,
  context: SessionRequestContext,
): Promise<{ token: string; expiresAt: Date }> {
  const token = generateSessionToken()
  const expiresAt = new Date(Date.now() + ADMIN_SESSION_TTL_HOURS * 60 * 60 * 1000)

  await db.adminSession.create({
    data: {
      adminId,
      tokenHash: hashSessionToken(token),
      expiresAt,
      ipHash: context.ipHash,
      userAgent: context.userAgent?.slice(0, 300) ?? null,
    },
  })

  const sessions = await db.adminSession.findMany({
    where: { adminId, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: 'desc' },
    skip: 5,
    select: { id: true },
  })
  if (sessions.length) {
    await db.adminSession.updateMany({
      where: { id: { in: sessions.map(({ id }) => id) } },
      data: { revokedAt: new Date() },
    })
  }

  return { token, expiresAt }
}

export async function setAdminSessionCookie(token: string, expiresAt: Date): Promise<void> {
  const cookieStore = await cookies()
  cookieStore.set(ADMIN_SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/',
    expires: expiresAt,
  })
}

export async function clearAdminSessionCookie(): Promise<void> {
  const cookieStore = await cookies()
  cookieStore.set(ADMIN_SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/',
    maxAge: 0,
  })
}

export async function getAuthenticatedAdmin(): Promise<AuthenticatedAdmin | null> {
  const cookieStore = await cookies()
  const token = cookieStore.get(ADMIN_SESSION_COOKIE_NAME)?.value
  if (!token) return null

  const session = await db.adminSession.findUnique({
    where: { tokenHash: hashSessionToken(token) },
    include: { admin: { select: { id: true, email: true, active: true } } },
  })

  if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now() || !session.admin.active) {
    return null
  }

  return { id: session.admin.id, email: session.admin.email, sessionId: session.id }
}

export async function requireAdmin(): Promise<AuthenticatedAdmin> {
  const admin = await getAuthenticatedAdmin()
  if (!admin) throw new NotAuthenticatedError('Administrator sign-in required')
  return admin
}

export async function revokeCurrentAdminSession(): Promise<void> {
  const cookieStore = await cookies()
  const token = cookieStore.get(ADMIN_SESSION_COOKIE_NAME)?.value
  if (!token) return

  await db.adminSession.updateMany({
    where: { tokenHash: hashSessionToken(token), revokedAt: null },
    data: { revokedAt: new Date() },
  })
}