import 'server-only'
import { assertSameOrigin, getClientIp } from './request'
import { hashIp } from './crypto'

/**
 * First call in every state-changing route handler.
 *
 * Bundles the two cross-cutting concerns that a mutating endpoint must not
 * forget:
 *
 *  - an Origin check, so a SameSite regression cannot silently become a CSRF hole
 *  - the client IP as an HMAC, for rate limiting that is stable per client but
 *    does not retain the raw address
 *
 * The IP is never returned to the caller; it is only handed to the service layer.
 */
export async function beginMutation(): Promise<{ ipHash: string | null }> {
  await assertSameOrigin()
  return { ipHash: hashIp(await getClientIp()) }
}

/** Request metadata for `createSession`, captured alongside the origin check. */
export async function beginMutationWithSessionContext() {
  const { ipHash } = await beginMutation()
  const { getSessionRequestContext } = await import('./request')
  const context = await getSessionRequestContext()
  return { ipHash, sessionContext: { ipHash: context.ipHash, userAgent: context.userAgent } }
}
