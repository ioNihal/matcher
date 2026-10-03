import { jsonOk, parseJson, route } from '@/lib/api'
import { verifyOtp } from '@/lib/otp'
import { verifyOtpSchema } from '@/lib/schemas'
import { beginMutation } from '@/lib/http'
import { setOtpVerificationCookie } from '@/lib/otp-cookie'

export const runtime = 'nodejs'

/**
 * Redeems a verification code.
 *
 * The resulting proof of verification is written to an httpOnly cookie and is
 * deliberately absent from the response body, so client-side JavaScript never
 * handles a credential that can authorise a registration or a PIN reset.
 */
export const POST = route(async (request: Request) => {
  await beginMutation()
  const body = await parseJson(request, verifyOtpSchema)

  const verified = await verifyOtp(body.phone, body.purpose, body.code)
  await setOtpVerificationCookie(verified.verificationToken, verified.purpose)

  return jsonOk({ verified: true })
})
