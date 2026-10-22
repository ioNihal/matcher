import { jsonOk, parseJson, route } from '@/lib/api'
import { requireUser } from '@/lib/session'
import { submitCrush, getSlots } from '@/lib/matching'
import { submitCrushSchema } from '@/lib/schemas'
import { beginMutation } from '@/lib/http'
import { getNumericSetting } from '@/lib/settings'

export const runtime = 'nodejs'

/**
 * The caller's own slots.
 *
 * Deliberately returns no phone number, in any direction: `getSlots` filters by the
 * session's own user id and its view type has no phone field at all, so there is
 * nothing here that could reveal who a slot points at — or that it points anywhere.
 * Matches are the only place a second person's number appears.
 *
 * `maxSlots` and `cooldownDays` travel with the slots because the client needs them to
 * render the grid and the "ready in N days" copy without a second request.
 */
export const GET = route(async () => {
  const user = await requireUser()

  const [slots, maxSlots, cooldownDays] = await Promise.all([
    getSlots(user.id),
    getNumericSetting('maxSlots'),
    getNumericSetting('cooldownDays'),
  ])

  return jsonOk({ slots, maxSlots, cooldownDays })
})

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
