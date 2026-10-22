import { assertCronSecret, jsonOk, route } from '@/lib/api'
import { env } from '@/lib/env'
import { drainSmsQueue } from '@/lib/sms/queue'

export const runtime = 'nodejs'

/**
 * Drains the queued match-notification SMS queue.
 *
 * Scheduled rather than run in the background by a long-lived worker, because
 * there is no reliable place to keep one on serverless: a process frozen or
 * recycled mid-flight would silently stop delivering notifications. A cron call is
 * externally triggered, so a missed run is visible as a gap in the logs instead.
 *
 * Opportunistic draining after a match commits means the common case is
 * effectively instant; this endpoint is the safety net for anything that slipped
 * through, and for retries after a provider outage.
 */
export const POST = route(async (request: Request) => {
  assertCronSecret(request, env.CRON_SECRET)

  const result = await drainSmsQueue(50)

  return jsonOk(result)
})

export const GET = POST
