import { z } from 'zod'
import { jsonOk, parseJson, route } from '@/lib/api'
import { authenticateAdmin } from '@/lib/admin-auth'
import { createAdminSession, setAdminSessionCookie } from '@/lib/admin-session'
import { beginMutationWithSessionContext } from '@/lib/http'

export const runtime = 'nodejs'

const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(12).max(128),
})

export const POST = route(async (request: Request) => {
  const { ipHash, sessionContext } = await beginMutationWithSessionContext()
  const body = await parseJson(request, loginSchema)
  const admin = await authenticateAdmin(body.email, body.password, ipHash)
  const session = await createAdminSession(admin.id, sessionContext)
  await setAdminSessionCookie(session.token, session.expiresAt)

  return jsonOk({ ok: true })
})