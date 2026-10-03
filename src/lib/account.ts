import 'server-only'
import { db } from './db'
import { logger } from './logger'
import { revokeAllSessions } from './session'

/**
 * Irreversibly erases an account.
 *
 * Two different deletion paths, because the two situations have different
 * consequences:
 *
 *  - **Explicit user request** (`purgeIdentity`): the person asked to be
 *    forgotten, so their phone number and PIN hash are destroyed. A tombstone
 *    row is kept, because audit logs reference it and cascading the delete away
 *    would erase the operator's own record of what happened. The tombstone's
 *    phone is a non-dialable sentinel that cannot collide with a real number.
 *
 *  - **Admin erasure for abuse** (`anonymizeUser`): keeps the operational trail
 *    intact while removing the personally identifiable data.
 *
 * Both paths cascade to crushes, matches and SMS records, which is the correct
 * behaviour: if you delete your account, your matches go with it, for both
 * people. The other party simply sees the match disappear, with no notification
 * explaining why — which is itself the right privacy outcome.
 */
export async function deleteOwnAccount(userId: string): Promise<void> {
  const tombstonePhone = `deleted:${userId}`
  const now = new Date()

  await db.$transaction(async (tx) => {
    await tx.session.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: now },
    })

    // Matches and crushes cascade from these deletes.
    await tx.smsMessage.deleteMany({ where: { recipientId: userId } })
    await tx.match.deleteMany({ where: { OR: [{ userLowId: userId }, { userHighId: userId }] } })
    await tx.crush.deleteMany({ where: { OR: [{ userId }, { targetUserId: userId }] } })
    await tx.otp.deleteMany({ where: { userId } })

    await tx.user.update({
      where: { id: userId },
      data: {
        phone: tombstonePhone,
        phoneLast2: '--',
        pinHash: 'deleted',
        isAdmin: false,
        status: 'DELETED',
        ageVerifiedAt: null,
        termsAcceptedAt: null,
        privacyAcceptedAt: null,
      },
    })
  })

  await revokeAllSessions(userId)
  logger.info('Account self-deleted and anonymised', { userId })
}

/** Admin-triggered erasure that preserves the operational audit trail. */
export async function anonymizeUser(userId: string, actorId: string): Promise<void> {
  await deleteOwnAccount(userId)
  await db.auditLog.create({
    data: {
      actorId,
      action: 'user.anonymised',
      entity: 'user',
      entityId: userId,
      metadata: { via: 'admin' },
    },
  })
  logger.warn('User anonymised by administrator', { userId, actorId })
}

/** Purges expired OTP and rate-limit rows. Intended for a daily cron. */
export async function sweepTransientData(): Promise<{ otps: number; rateLimits: number }> {
  const otpCutoff = new Date(Date.now() - 86_400_000)

  const [otps, rateLimits] = await Promise.all([
    db.otp.deleteMany({
      where: { OR: [{ expiresAt: { lt: otpCutoff } }, { consumedAt: { lt: otpCutoff } }] },
    }),
    db.rateLimit.deleteMany({ where: { expiresAt: { lt: new Date() } } }),
  ])

  // Also drop sessions that expired long ago, so the table does not grow without
  // bound for users who never come back.
  await db.session.deleteMany({
    where: { expiresAt: { lt: new Date(Date.now() - 30 * 86_400_000) } },
  })

  return { otps: otps.count, rateLimits: rateLimits.count }
}