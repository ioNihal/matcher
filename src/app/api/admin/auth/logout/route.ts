import { jsonOk, route } from '@/lib/api'
import { beginMutation } from '@/lib/http'
import { clearAdminSessionCookie, revokeCurrentAdminSession } from '@/lib/admin-session'

export const runtime = 'nodejs'

export const POST = route(async () => {
  await beginMutation()
  await revokeCurrentAdminSession()
  await clearAdminSessionCookie()
  return jsonOk({ ok: true })
})