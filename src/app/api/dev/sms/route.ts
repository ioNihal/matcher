import { ApiError, jsonOk, route } from '@/lib/api'
import { devToolsEnabled } from '@/lib/env'
import { clearMockSms, readMockSms } from '@/lib/sms/mock-inbox'
import { requireAdmin } from '@/lib/admin-session'
import { beginMutation } from '@/lib/http'

export const runtime = 'nodejs'

/**
 * Reads (or clears) the in-memory mock SMS inbox.
 *
 * This is the dev-only tool that makes the real registration flow testable without
 * a phone: request a code, read it here, paste it into the form.
 *
 * Gated on `devToolsEnabled`, which `env.ts` forces to false in production. The
 * second check is deliberate belt-and-braces — if that invariant in `env.ts` were
 * ever weakened, this route would still refuse to hand out verification codes.
 */
export const GET = route(async () => {
  await requireAdmin()
  assertDevTools()
  return jsonOk({ messages: await readMockSms(25) })
})

export const DELETE = route(async () => {
  await beginMutation()
  await requireAdmin()
  assertDevTools()
  await clearMockSms()
  return jsonOk({ ok: true })
})

function assertDevTools(): void {
  if (!devToolsEnabled || process.env.NODE_ENV === 'production') {
    // 404 rather than 403: this route does not exist as far as a production
    // client is concerned, so its presence is not even acknowledged.
    throw ApiError.notFound()
  }
}
