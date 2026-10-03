import { jsonOk, parseJson, route } from '@/lib/api'
import { requestOtp } from '@/lib/otp'
import { requestOtpSchema } from '@/lib/schemas'
import { beginMutation } from '@/lib/http'
import { maskPhone } from '@/lib/phone'

export const runtime = 'nodejs'

/**
 * Issues a verification code.
 *
 * Returns only the masked number: the response body should not be a place a full
 * mobile number is echoed back, and the client already knows what it typed.
 */
export const POST = route(async (request: Request) => {
  const { ipHash } = await beginMutation()
  const body = await parseJson(request, requestOtpSchema)

  const result = await requestOtp(body.phone, body.purpose, ipHash)

  return jsonOk({
    sent: true,
    phoneMasked: maskPhone(result.phone),
    expiresInSeconds: result.expiresInSeconds,
  })
})
