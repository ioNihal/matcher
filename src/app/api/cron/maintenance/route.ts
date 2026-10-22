import { assertCronSecret, jsonOk, route } from '@/lib/api'
import { env } from '@/lib/env'
import { expireStaleCrushes } from '@/lib/matching'
import { sweepTransientData } from '@/lib/account'
import { sweepExpiredOtps } from '@/lib/otp'

export const runtime = 'nodejs'
/** Table sweeps over a large dataset can outrun the default function timeout. */
export const maxDuration = 300

/**
 * Housekeeping: retire lapsed crushes and prune dead rows.
 *
 * Safe to run as often as the scheduler likes. Expiring a crush is idempotent, and
 * it is not what makes a lapsed crush unmatchable — the matching engine already
 * checks the cooldown itself — so a missed or late run changes reporting only, never
 * whether a match can occur.
 */
export const POST = route(async (request: Request) => {
  assertCronSecret(request, env.CRON_SECRET)

  const [crushes, transient] = await Promise.all([expireStaleCrushes(), sweepTransientData()])
  const otps = await sweepExpiredOtps()

  return jsonOk({ crushesExpired: crushes, otpsSwept: otps, ...transient })
})

export const GET = POST
