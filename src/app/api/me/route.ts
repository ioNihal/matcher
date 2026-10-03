import { jsonOk, route } from '@/lib/api'
import { db } from '@/lib/db'
import { requireUser } from '@/lib/session'
import { getNumericSetting } from '@/lib/settings'
import { listUserSessions } from '@/lib/session'

export const runtime = 'nodejs'

/** Everything the dashboard needs to render its shell in one round trip. */
export const GET = route(async () => {
  const user = await requireUser()

  const [row, activeSessions, sessionTtlDays] = await Promise.all([
    db.user.findUniqueOrThrow({
      where: { id: user.id },
      select: {
        phone: true,
        phoneLast2: true,
        isAdmin: true,
        ageVerifiedAt: true,
        termsAcceptedAt: true,
        privacyAcceptedAt: true,
        createdAt: true,
      },
    }),
    listUserSessions(user.id, user.sessionId),
    getNumericSetting('sessionTtlDays'),
  ])

  return jsonOk({
    // The user's own number, which they supplied. Never another person's.
    phone: row.phone,
    phoneLast2: row.phoneLast2,
    isAdmin: row.isAdmin,
    memberSince: row.createdAt,
    consents: {
      age: row.ageVerifiedAt !== null,
      terms: row.termsAcceptedAt !== null,
      privacy: row.privacyAcceptedAt !== null,
    },
    sessions: activeSessions,
    sessionTtlDays,
  })
})
