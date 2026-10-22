import { z } from 'zod'
import { jsonOk, route } from '@/lib/api'
import { requireAdmin } from '@/lib/admin-session'
import { listSmsMessages } from '@/lib/admin'
import { formatPhoneForDisplay } from '@/lib/phone'

export const runtime = 'nodejs'

const filterSchema = z.object({
  status: z.enum(['QUEUED', 'SENT', 'FAILED', 'SKIPPED']).optional(),
})

export const GET = route(async (request: Request) => {
  await requireAdmin()

  const url = new URL(request.url)
  const page = Number(url.searchParams.get('page') ?? '1') || 1
  const perPage = Math.min(Number(url.searchParams.get('perPage') ?? '50') || 50, 100)

  // Invalid filters are ignored rather than rejected: a mistyped query string in
  // an internal dashboard should degrade to "show everything", not an error page.
  const parsed = filterSchema.safeParse({ status: url.searchParams.get('status') ?? undefined })
  const status = parsed.success ? parsed.data.status : undefined

  const { rows, total } = await listSmsMessages({ status, page, perPage })

  return jsonOk({
    messages: rows.map((row) => ({
      ...row,
      toPhoneDisplay: formatPhoneForDisplay(row.toPhone),
    })),
    total,
    page,
    perPage,
  })
})
