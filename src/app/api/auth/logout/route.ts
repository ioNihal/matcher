import { jsonOk, route } from '@/lib/api'
import { beginMutation } from '@/lib/http'
import { clearSessionCookie, revokeCurrentSession } from '@/lib/session'

export const runtime = 'nodejs'

/**
 * Signs out.
 *
 * Revokes the session row rather than only clearing the cookie, so a stolen copy
 * of the token stops working immediately instead of remaining valid until expiry.
 */
export const POST = route(async () => {
  await beginMutation()
  await revokeCurrentSession()
  await clearSessionCookie()

  return jsonOk({ ok: true })
})
