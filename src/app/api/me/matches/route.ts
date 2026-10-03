import { jsonOk, route } from '@/lib/api'
import { requireUser } from '@/lib/session'
import { getMatches } from '@/lib/matching'

export const runtime = 'nodejs'

/**
 * Mutual matches for the signed-in user.
 *
 * The partner's number is returned because a match is, by definition, mutual: both
 * people put their own number in, so both already know it. This is the only place
 * another person's number is ever exposed to a user.
 */
export const GET = route(async () => {
  const user = await requireUser()
  return jsonOk({ matches: await getMatches(user.id) })
})
