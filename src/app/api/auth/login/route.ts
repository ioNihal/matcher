import { jsonOk, parseJson, route } from '@/lib/api'
import { authenticateWithPin } from '@/lib/auth'
import { loginSchema } from '@/lib/schemas'
import { beginMutationWithSessionContext } from '@/lib/http'
import { createSession, setSessionCookie } from '@/lib/session'

export const runtime = 'nodejs'

export const POST = route(async (request: Request) => {
  const { ipHash, sessionContext } = await beginMutationWithSessionContext()
  const body = await parseJson(request, loginSchema)

  const { userId } = await authenticateWithPin(body, ipHash)
  const session = await createSession(userId, sessionContext)
  await setSessionCookie(session.token, session.expiresAt)

  return jsonOk({ ok: true })
})
