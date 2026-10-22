import { jsonOk, route } from '@/lib/api'
import { requireAdmin } from '@/lib/admin-session'
import { listMatches } from '@/lib/admin'
import { formatPhoneForDisplay } from '@/lib/phone'

export const runtime = 'nodejs'

export const GET = route(async (request: Request) => {
  await requireAdmin()

  const url = new URL(request.url)
  const page = Number(url.searchParams.get('page') ?? '1') || 1
  const perPage = Math.min(Number(url.searchParams.get('perPage') ?? '50') || 50, 100)

  const { rows, total } = await listMatches({ page, perPage })

  return jsonOk({
    matches: rows.map((row) => ({
      id: row.id,
      createdAt: row.createdAt,
      // Keyed by the *owner* of the crush row, not by whose number appears in it.
      // `crushLow` is always the crush created by `userLow`, so `crushLow.targetPhone`
      // is userHigh's number — reading those two fields as "the low/high user's own
      // number" silently transposes the pair. Selecting the user rows states ownership
      // directly, and is what the column headers actually claim.
      //
      // Canonical ordering still applies: low/high is decided by uuid comparison, so
      // this does not depend on which user happened to submit first.
      lowUserPhone: formatPhoneForDisplay(row.userLow.phone),
      highUserPhone: formatPhoneForDisplay(row.userHigh.phone),
      notificationsQueued: row._count.smsMessages,
    })),
    total,
    page,
    perPage,
  })
})
