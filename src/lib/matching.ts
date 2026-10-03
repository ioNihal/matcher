import 'server-only'
import { Prisma, type CrushStatus } from '@/generated/prisma/client'
import { db } from './db'
import { logger } from './logger'
import { normalizeIndianPhone } from './phone'
import { getNumericSetting } from './settings'
import { consumeRateLimit, rateLimitKeys, rateLimitWindows } from './rate-limit'
import { enqueueMatchNotifications, drainSmsQueue } from './sms/queue'

/**
 * ============================================================================
 * The matching engine.
 * ============================================================================
 *
 * One invariant governs this file:
 *
 *   A one-sided crush must be completely invisible to the person who was added.
 *   Only a reciprocal crush may produce a notification.
 *
 * How that is achieved structurally:
 *
 *  1. `targetPhone` — not `targetUserId` — is the identity used for matching.
 *     A crush can target someone who has not registered yet, so the reciprocal
 *     lookup compares phone numbers. Whoever registers later simply becomes the
 *     owner of the rows already pointing at their number.
 *
 *  2. Nothing outside this module writes to `matches` or to the match
 *     notification queue, so there is no other code path that could leak.
 *
 *  3. `getSlots` and `getMatches` read only `WHERE userId = caller`. No
 *     user-facing query anywhere filters by `targetPhone`, because that is
 *     precisely the query that would reveal who has a crush on you.
 *
 *  4. The match row is created with `ON CONFLICT DO NOTHING ... RETURNING id`.
 *     A returned row means "this transaction won the race and owns the
 *     notification". No row means someone else already created it, so this
 *     transaction stays completely silent. Duplicate match events are therefore
 *     structurally impossible.
 *
 *  5. The notification queue has a unique constraint on (matchId, recipientId),
 *     so even a redundant invocation collapses at the database level.
 */

/** Concurrency failure surfaced to the caller as "try again". */
export class MatchContentionError extends Error {
  constructor() {
    super('Too many simultaneous requests. Please try again.')
    this.name = 'MatchContentionError'
  }
}

export type SubmitCrushResult =
  | { status: 'PENDING'; slotIndex: number; cooldownUntil: Date }
  | { status: 'MATCHED'; slotIndex: number; matchedAt: Date }

export class SubmitCrushError extends Error {
  constructor(
    message: string,
    readonly code:
      | 'INVALID_PHONE'
      | 'SELF_CRUSH'
      | 'SLOT_LOCKED'
      | 'SLOT_INVALID'
      | 'DUPLICATE_TARGET'
      | 'RATE_LIMITED'
      | 'TARGET_BLOCKED',
    readonly retryAt?: Date,
  ) {
    super(message)
    this.name = 'SubmitCrushError'
  }
}

export interface SlotView {
  slotIndex: number
  status: 'EMPTY' | CrushStatus
  cooldownUntil: Date | null
  createdAt: Date | null
  matchedAt: Date | null
}

export interface MatchView {
  id: string
  matchedAt: Date
  /** Only ever populated for a mutual match, where both sides consented. */
  partnerPhone: string
  mySlotIndex: number
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

export async function getSlots(userId: string): Promise<SlotView[]> {
  const maxSlots = await getNumericSetting('maxSlots')

  const rows = await db.crush.findMany({
    where: { userId },
    select: {
      slotIndex: true,
      status: true,
      cooldownUntil: true,
      createdAt: true,
      matchedAt: true,
    },
    orderBy: { slotIndex: 'asc' },
  })

  const occupied = new Map(rows.map((row) => [row.slotIndex, row]))

  const slots: SlotView[] = []
  for (let index = 1; index <= maxSlots; index += 1) {
    const row = occupied.get(index)
    slots.push({
      slotIndex: index,
      status: row?.status ?? 'EMPTY',
      // A slot whose crush matched is held indefinitely; anything else frees up
      // once its cooldown lapses, whether or not the UI has swept it yet.
      cooldownUntil:
        row && row.status === 'MATCHED'
          ? null
          : row && row.cooldownUntil.getTime() > Date.now()
            ? row.cooldownUntil
            : null,
      createdAt: row?.createdAt ?? null,
      matchedAt: row?.matchedAt ?? null,
    })
  }

  return slots
}

export async function getMatches(userId: string): Promise<MatchView[]> {
  const [rows, myCrushes] = await Promise.all([
    db.match.findMany({
      where: { OR: [{ userLowId: userId }, { userHighId: userId }] },
      select: {
        id: true,
        createdAt: true,
        userLowId: true,
        crushLowId: true,
        crushHighId: true,
        userLow: { select: { phone: true } },
        userHigh: { select: { phone: true } },
      },
      orderBy: { createdAt: 'desc' },
    }),
    db.crush.findMany({
      where: { userId },
      select: { id: true, slotIndex: true },
    }),
  ])

  const slotByCrushId = new Map(myCrushes.map((row) => [row.id, row.slotIndex]))

  return rows.map((row) => {
    const isLow = row.userLowId === userId
    return {
      id: row.id,
      matchedAt: row.createdAt,
      partnerPhone: isLow ? row.userHigh.phone : row.userLow.phone,
      mySlotIndex: slotByCrushId.get(isLow ? row.crushLowId : row.crushHighId) ?? 0,
    }
  })
}

// ---------------------------------------------------------------------------
// Write path
// ---------------------------------------------------------------------------

type Outcome =
  | { kind: 'PENDING'; crushId: string }
  | { kind: 'MATCHED'; crushId: string; matchId: string }
  | { kind: 'DUPLICATE'; crushId: string }

export interface SubmitCrushOptions {
  userId: string
  targetPhoneInput: string
  slotIndex: number
  /**
   * Pre-hashed client IP, or null.
   *
   * Passed in explicitly rather than read from `next/headers` so the engine stays
   * free of request-context coupling and can be exercised directly in tests.
   * Route handlers always supply it; internal callers pass null to skip the
   * per-network cap.
   */
  ipHash?: string | null
}

/**
 * Submits a crush into a slot, creating a mutual match when reciprocated.
 *
 * Retries on Postgres serialization failures and deadlocks. Both are transient
 * contention symptoms rather than logic errors, and retrying is what keeps a
 * burst of simultaneous submissions from surfacing as user-visible errors.
 */
export async function submitCrush(options: SubmitCrushOptions): Promise<SubmitCrushResult> {
  const { userId, targetPhoneInput, slotIndex, ipHash = null } = options
  const targetPhone = normalizeIndianPhone(targetPhoneInput)

  const maxSlots = await getNumericSetting('maxSlots')
  if (!Number.isInteger(slotIndex) || slotIndex < 1 || slotIndex > maxSlots) {
    throw new SubmitCrushError(`Choose a slot between 1 and ${maxSlots}.`, 'SLOT_INVALID')
  }

  await enforceSubmissionRateLimits(userId, ipHash)

  const { cooldownUntil, outcome } = await runWithRetry(() =>
    submitCrushTransaction({ userId, targetPhone, slotIndex }),
  )

  if (outcome.kind === 'MATCHED') {
    logger.info('Mutual match created', { userId, target: maskForLog(targetPhone) })

    // Opportunistic inline drain keeps the notification near-instant; the cron
    // route is the durable path. Never let a delivery hiccup fail the request.
    void drainSmsQueue(10).catch((error: unknown) => {
      logger.warn('Inline SMS drain failed; the cron route will retry', { error })
    })

    return { status: 'MATCHED', slotIndex, matchedAt: new Date() }
  }

  if (outcome.kind === 'DUPLICATE') {
    // Another transaction created this match first and owns the notifications.
    // Report the pending state honestly without sending anything.
    logger.info('Crush submission lost the match race; staying silent', {
      userId,
      target: maskForLog(targetPhone),
    })
  }

  return { status: 'PENDING', slotIndex, cooldownUntil }
}

async function enforceSubmissionRateLimits(
  userId: string,
  ipHash: string | null,
): Promise<void> {
  const [maxPerDayPerUser, maxPerDayPerIp] = await Promise.all([
    getNumericSetting('crushMaxPerDayPerUser'),
    getNumericSetting('crushMaxPerDayPerIp'),
  ])

  // The cooldown alone is a slow throttle. These daily caps stop a burst from
  // filling every slot in one sitting.
  const userDaily = await consumeRateLimit(
    rateLimitKeys.crushUserDay(userId),
    maxPerDayPerUser,
    rateLimitWindows.day,
  )
  if (!userDaily.allowed) {
    throw new SubmitCrushError(
      'You have used all of your submissions for today.',
      'RATE_LIMITED',
      userDaily.resetAt,
    )
  }

  if (!ipHash) return

  const ipDaily = await consumeRateLimit(
    rateLimitKeys.crushIpDay(ipHash),
    maxPerDayPerIp,
    rateLimitWindows.day,
  )
  if (!ipDaily.allowed) {
    throw new SubmitCrushError(
      'Too many submissions from this network today.',
      'RATE_LIMITED',
      ipDaily.resetAt,
    )
  }
}

async function submitCrushTransaction(input: {
  userId: string
  targetPhone: string
  slotIndex: number
}): Promise<{ cooldownUntil: Date; outcome: Outcome }> {
  const { userId, targetPhone, slotIndex } = input

  return db.$transaction(
    async (tx) => {
      const me = await tx.user.findUnique({
        where: { id: userId },
        select: { phone: true, status: true },
      })
      if (!me || me.status !== 'ACTIVE') {
        throw new SubmitCrushError('Your account is not active.', 'TARGET_BLOCKED')
      }
      if (me.phone === targetPhone) {
        throw new SubmitCrushError('You cannot add your own number.', 'SELF_CRUSH')
      }

      const target = await tx.user.findUnique({
        where: { phone: targetPhone },
        select: { id: true, phone: true, status: true },
      })
      if (target?.status === 'BLOCKED') {
        throw new SubmitCrushError('That number cannot be used right now.', 'TARGET_BLOCKED')
      }

      // ------------------------------------------------------------------
      // Serialise against every transaction that could produce a match
      // between these two people.
      //
      // Without this, two truly simultaneous opposite submissions would each
      // insert their crush and each look for the other's row. Under READ
      // COMMITTED neither can see the other's uncommitted insert, so both would
      // report "pending" and the match would never be created — a silently
      // lost match, which is the worst possible failure for this product.
      //
      // Acquiring transaction-scoped advisory locks on BOTH user ids, always in
      // sorted order, fixes it: the ordered protocol makes deadlock impossible,
      // and the loser of the race blocks until the winner commits. Under READ
      // COMMITTED each statement takes a fresh snapshot, so the loser then sees
      // the committed row and forms the match.
      // ------------------------------------------------------------------
      const lockKeys = target ? [userId, target.id].sort() : [userId]
      for (const key of lockKeys) {
        // The ::text cast matters: pg_advisory_xact_lock returns void, which
        // Prisma cannot deserialise out of a $queryRaw result set.
        await tx.$queryRaw(Prisma.sql`
          SELECT pg_advisory_xact_lock(hashtextextended(${`fmc:user:${key}`}, 0))::text AS acquired
        `)
      }

      const now = new Date()
      const cooldownDays = await getNumericSetting('cooldownDays')
      // Frozen at submission time. Later admin changes to the cooldown setting
      // never retroactively shorten or extend a slot that already exists.
      const cooldownUntil = new Date(now.getTime() + cooldownDays * 86_400_000)

      // Retire every one of this user's lapsed crushes before evaluating slot
      // availability.
      //
      // The partial unique index on (userId, targetPhone) keys off `status`,
      // so if a lapsed row were still labelled ACTIVE the database would reject
      // a legitimate re-submission while the application predicate allowed it.
      // Reconciling here keeps the two in agreement, is a single indexed update
      // over at most `maxSlots` rows, and is covered by the advisory lock
      // already held above.
      await tx.crush.updateMany({
        where: { userId, status: 'ACTIVE', cooldownUntil: { lte: now } },
        data: { status: 'EXPIRED' },
      })

      const existing = await tx.crush.findUnique({
        where: { userId_slotIndex: { userId, slotIndex } },
        select: { id: true, status: true, cooldownUntil: true },
      })

      if (existing) {
        if (existing.status === 'MATCHED') {
          throw new SubmitCrushError('That slot is already a mutual match.', 'SLOT_LOCKED')
        }
        if (existing.status === 'ACTIVE') {
          throw new SubmitCrushError(
            'That slot is still cooling down.',
            'SLOT_LOCKED',
            existing.cooldownUntil,
          )
        }
        // EXPIRED: the slot is free again.
      }

      const liveDuplicate = await tx.crush.findFirst({
        where: {
          userId,
          targetPhone,
          status: { not: 'EXPIRED' },
          // Belt and braces: the bulk reconcile above already guarantees this,
          // but the predicate stays honest if that logic is ever refactored.
          cooldownUntil: { gt: now },
        },
        select: { slotIndex: true },
      })
      if (liveDuplicate) {
        throw new SubmitCrushError(
          `You already have that number in slot ${liveDuplicate.slotIndex}.`,
          'DUPLICATE_TARGET',
        )
      }

      const crush = await tx.crush.create({
        data: {
          userId,
          slotIndex,
          targetPhone,
          targetUserId: target?.id ?? null,
          status: 'ACTIVE',
          cooldownUntil,
        },
        select: { id: true },
      })

      // ------------------------------------------------------------------
      // Reciprocal lookup — the only place a match can ever be created.
      //
      // `cooldownUntil > now()` is part of the predicate rather than relying on
      // the status column alone. The sweep that flips rows to EXPIRED is
      // housekeeping for reporting; if it lags or has not run yet, a lapsed
      // crush would otherwise still be able to produce a match, quietly
      // defeating the cooldown.
      // ------------------------------------------------------------------
      const reciprocal = target
        ? await tx.crush.findFirst({
            where: {
              userId: target.id,
              targetPhone: me.phone,
              status: 'ACTIVE',
              cooldownUntil: { gt: now },
            },
            select: { id: true, userId: true },
          })
        : null

      if (!reciprocal || !target) {
        return { cooldownUntil, outcome: { kind: 'PENDING', crushId: crush.id } }
      }

      const matchedAt = new Date()

      await tx.crush.updateMany({
        where: { id: { in: [crush.id, reciprocal.id] } },
        data: { status: 'MATCHED', matchedAt },
      })

      const [lowId, highId] = target.id < userId ? [target.id, userId] : [userId, target.id]
      const [lowCrushId, highCrushId] =
        target.id < userId ? [reciprocal.id, crush.id] : [crush.id, reciprocal.id]

      // The single most important statement in the product. RETURNING yields a
      // row only to the transaction that actually inserted the match, so
      // exactly one of two racing submissions enqueues notifications.
      const inserted = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        INSERT INTO matches (id, "userLowId", "userHighId", "crushLowId", "crushHighId", "createdAt")
        VALUES (gen_random_uuid(), ${lowId}, ${highId}, ${lowCrushId}, ${highCrushId}, ${matchedAt})
        ON CONFLICT ("userLowId", "userHighId") DO NOTHING
        RETURNING id
      `)

      if (inserted.length === 0) {
        return { cooldownUntil, outcome: { kind: 'DUPLICATE', crushId: crush.id } }
      }

      const matchId = inserted[0]!.id

      await enqueueMatchNotifications(tx, {
        matchId,
        recipients: [
          { userId, phone: me.phone },
          { userId: target.id, phone: target.phone },
        ],
      })

      return { cooldownUntil, outcome: { kind: 'MATCHED', crushId: crush.id, matchId } }
    },
    { isolationLevel: 'ReadCommitted', timeout: 10_000, maxWait: 10_000 },
  )
}

// ---------------------------------------------------------------------------
// Concurrency helpers
// ---------------------------------------------------------------------------

const MAX_TRANSACTION_ATTEMPTS = 4

/**
 * Retries transient Postgres conflicts.
 *
 * 40001 (serialization failure) and 40P01 (deadlock) mean the transaction lost
 * a race, not that the request was wrong. Retrying is what lets a burst of
 * simultaneous submissions resolve cleanly instead of erroring.
 *
 * Deadlocks should not occur given the ordered advisory-lock protocol above;
 * they are still handled because a future code path could reintroduce one, and
 * failing a match submission on a retryable conflict would be a real bug.
 */
async function runWithRetry<T>(operation: () => Promise<T>): Promise<T> {
  let lastError: unknown

  for (let attempt = 1; attempt <= MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
    try {
      return await operation()
    } catch (error) {
      if (!isRetryableConflict(error)) throw error
      lastError = error
      logger.warn('Retrying after a database conflict', {
        attempt,
        code: errorCode(error),
      })
      // Jittered backoff so simultaneous retries do not re-collide.
      await new Promise((resolve) => setTimeout(resolve, 15 * attempt + Math.random() * 25))
    }
  }

  throw lastError instanceof Error ? lastError : new MatchContentionError()
}

function isRetryableConflict(error: unknown): boolean {
  const code = errorCode(error)
  return code === '40001' || code === '40P01'
}

function errorCode(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) return null
  const candidate = (error as { code?: unknown }).code
  return typeof candidate === 'string' ? candidate : null
}

// ---------------------------------------------------------------------------
// Maintenance
// ---------------------------------------------------------------------------

/**
 * Retires ACTIVE crushes whose cooldown has elapsed.
 *
 * An expired crush no longer participates in matching: a reciprocal submission
 * six months later must not produce a match. Rows are kept rather than deleted
 * so administrators retain an accurate submission history.
 *
 * Batched so a large backlog cannot hold one long transaction, and guarded by
 * `status = 'ACTIVE'` so repeated runs are idempotent.
 */
export async function expireStaleCrushes(batchSize = 500): Promise<number> {
  const expired = await db.crush.findMany({
    where: { status: 'ACTIVE', cooldownUntil: { lt: new Date() } },
    select: { id: true },
    take: batchSize,
  })

  if (expired.length === 0) return 0

  const result = await db.crush.updateMany({
    where: { id: { in: expired.map((c) => c.id) }, status: 'ACTIVE' },
    data: { status: 'EXPIRED' },
  })

  if (result.count > 0) logger.info('Expired stale crushes', { count: result.count })
  return result.count
}

/**
 * Links crush rows to a newly registered target.
 *
 * Matching itself never depends on `targetUserId` — it always compares phone
 * numbers — so a missed backfill cannot cause a missed match. It exists purely
 * so administrative reporting can resolve crushes by user id.
 */
export async function linkCrushesToNewUser(userId: string, phone: string): Promise<number> {
  const result = await db.crush.updateMany({
    where: { targetPhone: phone, targetUserId: null },
    data: { targetUserId: userId },
  })
  if (result.count > 0) {
    logger.info('Linked pending crushes to a newly registered user', {
      userId,
      count: result.count,
    })
  }
  return result.count
}

function maskForLog(phone: string): string {
  return phone.replace(/\d(?=\d{4})/g, '•')
}