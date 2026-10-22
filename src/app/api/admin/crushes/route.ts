import { jsonOk, route } from '@/lib/api'
import { requireAdmin } from '@/lib/admin-session'
import { listCrushes } from '@/lib/admin'
import { formatPhoneForDisplay } from '@/lib/phone'

export const runtime = 'nodejs'

/**
 * Every crush, including one-sided ones.
 *
 * This is the administrative capability the privacy model grants an operator and
 * denies to users. It is read-only on purpose: an operator investigating a support
 * complaint has no reason to create or alter crushes, and removing that write
 * ability means a compromised admin session cannot fabricate matchmaking data.
 */
export const GET = route(async (request: Request) => {
  await requireAdmin()

  const url = new URL(request.url)
  const page = Number(url.searchParams.get('page') ?? '1') || 1
  const perPage = Math.min(Number(url.searchParams.get('perPage') ?? '50') || 50, 100)

  const { rows, total } = await listCrushes({ page, perPage })

  return jsonOk({
    crushes: rows.map((row) => ({
      ...row,
      targetPhoneDisplay: formatPhoneForDisplay(row.targetPhone),
      ownerPhoneDisplay: formatPhoneForDisplay(row.user.phone),
      // Distinguishes "aimed at someone who has not registered" from "aimed at a
      // real account", which is the first thing an operator checks.
      targetRegistered: row.targetUserId !== null,
    })),
    total,
    page,
    perPage,
  })
})
