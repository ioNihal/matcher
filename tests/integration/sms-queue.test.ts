import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { submitCrush } from '@/lib/matching'
import { drainSmsQueue } from '@/lib/sms/queue'
import { SmsProviderError, type SmsProvider } from '@/lib/sms/provider'
import { updateSetting } from '@/lib/settings'
import { closeDb, createUser, resetDatabase } from '../helpers/factory'

beforeEach(async () => {
  await resetDatabase()
})

afterAll(async () => {
  await closeDb()
})

/** A provider that records what it was asked to send and always fails. */
function failingProvider(): SmsProvider & { calls: string[] } {
  const calls: string[] = []
  return {
    name: 'test-failing',
    calls,
    async sendOtp() {
      return { providerMessageId: 'unused' }
    },
    async sendMatchNotification(input) {
      calls.push(input.to)
      throw new SmsProviderError('provider exploded', true)
    },
  }
}

/** Builds a genuine match, so there are two genuine notifications to work with. */
async function createMatch(): Promise<{ a: string; b: string }> {
  const ada = await createUser()
  const bob = await createUser()

  await submitCrush({ userId: ada.id, targetPhoneInput: bob.phone, slotIndex: 1 })
  await submitCrush({ userId: bob.id, targetPhoneInput: ada.phone, slotIndex: 1 })

  return { a: ada.id, b: bob.id }
}

/**
 * Lets the fire-and-forget inline drain finish.
 *
 * `submitCrush` triggers a drain without awaiting it, so without this every
 * assertion below would race the very code it is inspecting.
 */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 300))
}

/**
 * Puts the notifications back in the queue so a test can drive the drain itself.
 *
 * Test-only: production has no path that moves a SENT row back to QUEUED.
 */
async function requeueAll(): Promise<void> {
  await db.smsMessage.updateMany({
    where: { status: 'SENT' },
    data: { status: 'QUEUED', attempts: 0, nextRetryAt: new Date(Date.now() - 1000) },
  })
}

describe('SMS queue drain', () => {
  it('delivers queued match notifications to both sides', async () => {
    const { a, b } = await createMatch()
    await settle()

    // The inline drain already delivered them; a second pass has nothing to do.
    expect(await drainSmsQueue(10)).toMatchObject({ claimed: 0, sent: 0 })

    const sent = await db.smsMessage.findMany({ where: { status: 'SENT' } })
    expect(sent).toHaveLength(2)

    const [phoneA, phoneB] = await Promise.all([phoneOf(a), phoneOf(b)])
    expect(sent.map((row) => row.toPhone).sort()).toEqual([phoneA, phoneB].sort())
  })

  it('re-queues a failed delivery instead of losing it', async () => {
    await createMatch()
    await settle()
    await requeueAll()

    const provider = failingProvider()
    const result = await drainSmsQueue(10, provider)

    expect(provider.calls).toHaveLength(2)
    expect(result).toMatchObject({ claimed: 2, failed: 2, sent: 0 })

    // A retryable failure goes back to QUEUED with its attempt count advanced, so the
    // cron route picks it up again rather than the message being silently dropped.
    const rows = await db.smsMessage.findMany({ orderBy: { createdAt: 'asc' } })
    expect(rows.every((row) => row.status === 'QUEUED')).toBe(true)
    expect(rows.every((row) => row.attempts === 1)).toBe(true)
    expect(rows.every((row) => row.lastError !== null)).toBe(true)
    expect(rows.every((row) => row.nextRetryAt.getTime() > Date.now())).toBe(true)
  })

  it('gives up permanently once attempts are exhausted', async () => {
    await createMatch()
    await settle()
    await requeueAll()

    const provider = failingProvider()

    // MAX_ATTEMPTS is five. Each run re-arms nextRetryAt into the future, so pull it
    // back to make the next run eligible.
    for (let round = 0; round < 5; round += 1) {
      await drainSmsQueue(10, provider)
      await db.smsMessage.updateMany({
        where: { status: 'QUEUED' },
        data: { nextRetryAt: new Date(Date.now() - 1000) },
      })
    }

    const rows = await db.smsMessage.findMany()
    expect(rows).toHaveLength(2)
    expect(rows.every((row) => row.status === 'FAILED')).toBe(true)
    expect(rows.every((row) => row.attempts === 5)).toBe(true)

    // A sixth drain must not resurrect them.
    expect((await drainSmsQueue(10, provider)).claimed).toBe(0)
  })

  /**
   * Regression: an account can be deleted while a drain is mid-flight, which cascades
   * the queued SMS row away. The write-back has to tolerate the row no longer existing.
   *
   * With a plain `update` this threw P2025, which rejected the whole batch and left
   * every other claimed row stranded until its lease expired — and turned the cron
   * route into a 500.
   */
  it('survives a row vanishing mid-drain', async () => {
    await createMatch()
    await settle()
    await requeueAll()

    const doomed = await db.smsMessage.findFirstOrThrow()

    const deletingProvider: SmsProvider = {
      name: 'test-deleting',
      async sendOtp() {
        return { providerMessageId: 'unused' }
      },
      async sendMatchNotification() {
        // Stand in for an account deletion racing the cron route.
        await db.smsMessage.deleteMany({ where: { id: doomed.id } })
        throw new SmsProviderError('provider exploded', true)
      },
    }

    const result = await drainSmsQueue(10, deletingProvider)

    // The batch completed instead of throwing, and the surviving row was still
    // recorded: one deletion must not take the whole drain down with it.
    expect(result).toMatchObject({ claimed: 2, failed: 2 })
    expect(await db.smsMessage.count({ where: { id: doomed.id } })).toBe(0)

    const survivors = await db.smsMessage.findMany()
    expect(survivors).toHaveLength(1)
    expect(survivors[0]!.status).toBe('QUEUED')
  })

  it('marks the whole batch SKIPPED when an admin disables SMS', async () => {
    await createMatch()
    await settle()
    await requeueAll()

    // updateSetting rather than a raw write: the drain reads a cached value, so
    // bypassing it here would not exercise the real path.
    await updateSetting('smsEnabled', false, null)

    const result = await drainSmsQueue(10, failingProvider())

    expect(result.skipped).toBe(2)
    expect(await db.smsMessage.count({ where: { status: 'SKIPPED' } })).toBe(2)
  })
})

async function phoneOf(userId: string): Promise<string> {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { phone: true } })
  return user.phone
}
