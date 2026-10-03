import { ApiError, jsonOk, parseJson, route } from '@/lib/api'
import { resetPin } from '@/lib/auth'
import { resetPinSchema } from '@/lib/schemas'
import { beginMutation } from '@/lib/http'
import { clearOtpVerificationCookie, readOtpVerificationCookie } from '@/lib/otp-cookie'

export const runtime = 'nodejs'

/**
 * Replaces a forgotten PIN.
 *
 * Every existing session is revoked by the service, so the caller is not signed
 * in afterwards and must sign in again with the new PIN.
 */
export const POST = route(async (request: Request) => {
  await beginMutation()
  const body = await parseJson(request, resetPinSchema)

  const verificationToken = await readOtpVerificationCookie('RESET_PIN')
  if (!verificationToken) {
    throw ApiError.badRequest('Verify your mobile number first.', 'OTP_NOT_VERIFIED')
  }

  try {
    await resetPin({ phone: body.phone, newPin: body.newPin, verificationToken })
    return jsonOk({ ok: true })
  } finally {
    await clearOtpVerificationCookie('RESET_PIN')
  }
})
