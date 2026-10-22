import { jsonOk, route } from '@/lib/api'
import { requireAdmin } from '@/lib/admin-session'
import { getStats } from '@/lib/admin'

export const runtime = 'nodejs'

export const GET = route(async () => {
  await requireAdmin()
  return jsonOk(await getStats())
})
