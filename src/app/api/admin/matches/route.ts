import { jsonOk, route } from '@/lib/api'
import { requireAdmin } from '@/lib/session'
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
      // Canonical ordering, so "who is low and who is high" never depends on which
      // user happened to submit first.
      lowPhone: formatPhoneForDisplay(row.crushLow.targetPhone),
      highPhone: formatPhoneForDisplay(row.crushHigh.targetPhone),
      notificationsQueued: row._count.smsMessages,
    })),
    total,
    page,
    perPage,
  })
})
