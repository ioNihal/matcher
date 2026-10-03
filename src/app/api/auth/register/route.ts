import { ApiError, jsonOk, parseJson, route } from '@/lib/api'
import { registerAccount } from '@/lib/auth'
import { registerSchema } from '@/lib/schemas'
import { beginMutationWithSessionContext } from '@/lib/http'
import { clearOtpVerificationCookie, readOtpVerificationCookie } from '@/lib/otp-cookie'
import { createSession, setSessionCookie } from '@/lib/session'

export const runtime = 'nodejs'

/**
 * Creates an account and signs the user in.
 *
 * The single-use proof cookie is cleared on every path, including failures.
 * Leaving it behind would let a failed attempt be retried without a fresh OTP
 * even after the user changed their mind.
 */
export const POST = route(async (request: Request) => {
  const { sessionContext } = await beginMutationWithSessionContext()
  const body = await parseJson(request, registerSchema)

  const verificationToken = await readOtpVerificationCookie('REGISTER')
  if (!verificationToken) {
    throw ApiError.badRequest('Verify your mobile number first.', 'OTP_NOT_VERIFIED')
  }

  try {
    const { userId } = await registerAccount({ ...body, verificationToken })
    const session = await createSession(userId, sessionContext)
    await setSessionCookie(session.token, session.expiresAt)

    return jsonOk({ ok: true }, { status: 201 })
  } finally {
    await clearOtpVerificationCookie('REGISTER')
  }
})
