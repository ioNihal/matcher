import 'server-only'
import { headers } from 'next/headers'
import { env } from './env'
import { hashIp } from './crypto'
import type { SessionRequestContext } from './session'

/**
 * Client IP resolution.
 *
 * `x-forwarded-for` is a comma-separated chain of proxies followed by the
 * originating address. On Vercel the leftmost entries are internal load
 * balancers, so we take the last entry. The value is only ever stored as an
 * HMAC — see `hashIp`.
 */
export async function getClientIp(): Promise<string | null> {
  const headerList = await headers()
  const forwarded = headerList.get('x-forwarded-for')
  if (forwarded) {
    const chain = forwarded.split(',').map((part) => part.trim()).filter(Boolean)
    const candidate = chain[chain.length - 1]
    if (candidate) return candidate
  }
  return headerList.get('x-real-ip') ?? headerList.get('cf-connecting-ip')
}

export async function getUserAgent(): Promise<string | null> {
  const headerList = await headers()
  return headerList.get('user-agent')
}

/**
 * Bundles the request metadata `createSession` records, so route handlers have
 * one call to make instead of two and the shape cannot drift.
 */
export async function getSessionRequestContext(): Promise<SessionRequestContext> {
  const [ip, userAgent] = await Promise.all([getClientIp(), getUserAgent()])
  return { ipHash: hashIp(ip), userAgent }
}

/**
 * CSRF defence for cookie-authenticated mutations.
 *
 * The session cookie is SameSite=Lax, which already blocks cross-site POSTs, but
 * an explicit origin check means a SameSite regression cannot silently become a
 * CSRF hole. Requests without an Origin header (curl, server-to-server) are
 * allowed through; browsers always send it on cross-origin fetches.
 */
export async function assertSameOrigin(): Promise<void> {
  const headerList = await headers()
  const origin = headerList.get('origin')

  if (!origin) return

  const allowed = new Set([env.APP_URL])

  // Permit the bare host, for deployments behind a proxy that rewrites Origin.
  try {
    allowed.add(new URL(env.APP_URL).origin)
  } catch {
    /* APP_URL is validated at startup; this branch is unreachable. */
  }

  if (env.VERCEL_ENV === 'preview' && env.VERCEL_URL) {
    try {
      allowed.add(new URL(`https://${env.VERCEL_URL}`).origin)
    } catch {
      // Ignore an invalid platform host rather than weakening the origin check.
    }
  }

  if (!allowed.has(origin)) {
    throw new OriginNotAllowedError()
  }
}

export class OriginNotAllowedError extends Error {
  constructor() {
    super('Cross-origin request blocked')
    this.name = 'OriginNotAllowedError'
  }
}