import { jsonOk, parseJson, route } from '@/lib/api'
import { requireUser } from '@/lib/session'
import { submitCrush } from '@/lib/matching'
import { submitCrushSchema } from '@/lib/schemas'
import { beginMutation } from '@/lib/http'

export const runtime = 'nodejs'

/**
 * Submits a crush into a slot.
 *
 * The response deliberately does not say whether the target has an account, or
 * whether they have already added this user. Both would let a caller probe the
 * platform by watching how the response changes.
 */
export const POST = route(async (request: Request) => {
  const { ipHash } = await beginMutation()
  const user = await requireUser()
  const body = await parseJson(request, submitCrushSchema)

  const result = await submitCrush({
    userId: user.id,
    targetPhoneInput: body.targetPhone,
    slotIndex: body.slotIndex,
    ipHash,
  })

  return jsonOk(
    result.status === 'MATCHED'
      ? { status: 'MATCHED', slotIndex: result.slotIndex, matchedAt: result.matchedAt }
      : { status: 'PENDING', slotIndex: result.slotIndex, cooldownUntil: result.cooldownUntil },
    { status: 201 },
  )
})
