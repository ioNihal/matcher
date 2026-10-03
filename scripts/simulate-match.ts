/**
 * End-to-end rehearsal of the matching engine against a real database.
 *
 * Creates two throwaway users, submits reciprocal crushes, and asserts that a match
 * and two notifications were produced — then reports what it did. Nothing is left
 * behind: both users and all their rows are removed at the end.
 *
 * Useful as a smoke test of the real provider path (including MSG91 credentials)
 * without touching real numbers, since every number used is in the 90000xxxxx
 * range.
 *
 *   npm run simulate
 */
import 'dotenv/config'
import { db } from '../src/lib/db'
import { hashPin } from '../src/lib/crypto'
import { normalizeIndianPhone, phoneLastTwo } from '../src/lib/phone'
import { submitCrush, getMatches, getSlots } from '../src/lib/matching'
import { drainSmsQueue } from '../src/lib/sms/queue'

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`Assertion failed: ${message}`)
}

async function main() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to run the simulation against production.')
  }

  const suffix = String(Date.now()).slice(-4)
  const phoneA = normalizeIndianPhone(`900000${suffix}`)
  const phoneB = normalizeIndianPhone(`900001${suffix}`)
  const pinHash = await hashPin('1234')

  const created: string[] = []

  try {
    for (const phone of [phoneA, phoneB]) {
      const user = await db.user.create({
        data: {
          phone,
          phoneLast2: phoneLastTwo(phone),
          pinHash,
          ageVerifiedAt: new Date(),
          termsAcceptedAt: new Date(),
          privacyAcceptedAt: new Date(),
        },
        select: { id: true },
      })
      created.push(user.id)
    }

    const [alice, bob] = created as [string, string]

    console.log('1. Alice adds Bob — must stay invisible')
    const first = await submitCrush({ userId: alice, targetPhoneInput: phoneB, slotIndex: 1 })
    console.log(`   ${first.status}`)

    assert((await getMatches(bob)).length === 0, 'Bob must not see a match yet')
    assert(
      (await db.smsMessage.count({ where: { template: 'MATCH_NOTIFICATION' } })) === 0,
      'no notification may be sent for a one-sided crush',
    )
    console.log('   Bob sees nothing, and no SMS was sent. Correct.\n')

    console.log('2. Bob adds Alice — must produce a match')
    const second = await submitCrush({ userId: bob, targetPhoneInput: phoneA, slotIndex: 1 })
    console.log(`   ${second.status}`)
    assert(second.status === 'MATCHED', 'reciprocation must produce a match')

    const [aliceMatches, bobMatches] = await Promise.all([
      getMatches(alice),
      getMatches(bob),
    ])
    assert(aliceMatches.length === 1, 'Alice must see exactly one match')
    assert(bobMatches.length === 1, 'Bob must see exactly one match')
    assert(aliceMatches[0]!.partnerPhone === phoneB, 'Alice must see Bob’s number')
    assert(bobMatches[0]!.partnerPhone === phoneA, 'Bob must see Alice’s number')
    console.log('   Both sides see the same match, symmetrically.\n')

    console.log('3. Notifications')
    const notifications = await db.smsMessage.findMany({
      where: { template: 'MATCH_NOTIFICATION' },
      select: { toPhone: true, status: true, provider: true },
    })
    assert(notifications.length === 2, `expected 2 notifications, found ${notifications.length}`)

    // `submitCrush` fires an inline drain without awaiting it, so delivery is
    // already in flight by the time we get here. Poll rather than assume, or this
    // would race the very code it is meant to exercise.
    const deadline = Date.now() + 5_000
    let statuses = await currentStatuses()
    while (Date.now() < deadline && statuses.some((s) => s === 'QUEUED')) {
      await sleep(100)
      statuses = await currentStatuses()
    }

    assert(
      statuses.every((status) => status === 'SENT'),
      `every notification should end up SENT, got ${statuses.join(', ')}`,
    )
    console.log(`   ${statuses.length} notifications, provider=${notifications[0]!.provider}`)
    console.log(`   statuses: ${statuses.join(', ')}`)

    // Nothing left for the cron route to do, which is the point of the inline drain.
    const drained = await drainSmsQueue(10)
    assert(drained.claimed === 0, 'a second drain should find nothing left to claim')
    console.log(`   re-drain claimed ${drained.claimed}, as expected\n`)

    console.log('4. Slot is now held permanently')
    const slots = await getSlots(alice)
    assert(slots[0]!.status === 'MATCHED', 'a matched slot must not free up')
    console.log(`   slot 1 status: ${slots[0]!.status}\n`)

    console.log('All assertions passed.')
  } finally {
    // Matches, crushes and SMS cascade from the user delete.
    if (created.length > 0) {
      await db.user.deleteMany({ where: { id: { in: created } } })
      console.log(`\nCleaned up ${created.length} test users.`)
    }
    await db.$disconnect()
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function currentStatuses(): Promise<string[]> {
  const rows = await db.smsMessage.findMany({
    where: { template: 'MATCH_NOTIFICATION' },
    select: { status: true },
    orderBy: { createdAt: 'asc' },
  })
  return rows.map((row) => row.status)
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
