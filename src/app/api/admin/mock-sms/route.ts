import { jsonOk, route } from '@/lib/api'
import { requireAdmin } from '@/lib/admin-session'
import { beginMutation } from '@/lib/http'
import { mockSmsEnabled } from '@/lib/env'
import { clearMockSms, readMockSms } from '@/lib/sms/mock-inbox'

export const runtime = 'nodejs'

export const GET = route(async () => {
  await requireAdmin()
  return jsonOk({
    enabled: mockSmsEnabled,
    messages: mockSmsEnabled ? await readMockSms(50) : [],
  })
})

export const DELETE = route(async () => {
  await beginMutation()
  await requireAdmin()
  if (!mockSmsEnabled) return jsonOk({ cleared: false })
  await clearMockSms()
  return jsonOk({ cleared: true })
})