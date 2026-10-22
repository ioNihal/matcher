import { z } from 'zod'
import { ApiError, jsonOk, parseJson, route } from '@/lib/api'
import { requireAdmin } from '@/lib/admin-session'
import { getSettings, updateSetting, SETTING_BOUNDS, SETTING_KEYS, type SettingKey } from '@/lib/settings'
import { recordAudit } from '@/lib/audit'
import { beginMutation } from '@/lib/http'

export const runtime = 'nodejs'

export const GET = route(async () => {
  await requireAdmin()

  // Bounds are returned alongside the values so the dashboard can render
  // constraints and client-side validation from one response instead of hardcoding
  // them in two places.
  return jsonOk({ settings: await getSettings(), bounds: SETTING_BOUNDS })
})

const updateSchema = z.object({
  updates: z
    .record(z.string(), z.union([z.number(), z.boolean()]))
    .refine((value) => Object.keys(value).length > 0, 'No settings supplied')
    .refine(
      (value) => Object.keys(value).every((key) => (SETTING_KEYS as readonly string[]).includes(key)),
      'Unknown setting key',
    ),
})

export const PATCH = route(async (request: Request) => {
  const { ipHash } = await beginMutation()
  const admin = await requireAdmin()
  const { updates } = await parseJson(request, updateSchema)

  const before = await getSettings()

  // Applied one key at a time so a single bad value cannot leave the set half
  // applied; `updateSetting` validates bounds before writing.
  for (const [key, value] of Object.entries(updates)) {
    try {
      await updateSetting(key as SettingKey, value, admin.id)
    } catch (error) {
      throw ApiError.badRequest(error instanceof Error ? error.message : 'Invalid value')
    }
  }

  const after = await getSettings()

  const changed = Object.keys(updates).filter(
    (key) => after[key as SettingKey] !== before[key as SettingKey],
  )

  await recordAudit({
    actorId: null,
    adminActorId: admin.id,
    action: 'settings.updated',
    entity: 'settings',
    entityId: changed.join(','),
    metadata: { changes: updates },
    ipHash,
  })

  return jsonOk({ settings: after, changed })
})
