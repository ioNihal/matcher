import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { db } from '@/lib/db'
import {
  expireStaleCrushes,
  getMatches,
  getSlots,
  SubmitCrushError,
  submitCrush,
} from '@/lib/matching'
import { updateSetting } from '@/lib/settings'
import { closeDb, createUser, fakePhone, resetDatabase, seedCrush, type TestUser } from '../helpers/factory'

beforeEach(async () => {
  await resetDatabase()
})

afterAll(async () => {
  await closeDb()
})

async function matchRowCount(): Promise<number> {
  return db.match.count()
}

async function matchSmsCount(): Promise<number> {
  return db.smsMessage.count({ where: { template: 'MATCH_NOTIFICATION' } })
}

describe('one-sided crush stays invisible', () => {
  it('creates no match and no notification when only one side submits', async () => {
    const ada = await createUser()
    const bob = await createUser()

    const result = await submitCrush({
      userId: ada.id,
      targetPhoneInput: bob.phone,
      slotIndex: 1,
    })

    expect(result.status).toBe('PENDING')
    expect(await matchRowCount()).toBe(0)
    expect(await matchSmsCount()).toBe(0)

    // Bob's entire visible world is unchanged.
    expect(await getSlots(bob.id)).toEqual([
      { slotIndex: 1, status: 'EMPTY', cooldownUntil: null, createdAt: null, matchedAt: null },
      { slotIndex: 2, status: 'EMPTY', cooldownUntil: null, createdAt: null, matchedAt: null },
      { slotIndex: 3, status: 'EMPTY', cooldownUntil: null, createdAt: null, matchedAt: null },
    ])
    expect(await getMatches(bob.id)).toEqual([])
  })

  it('does not tell Bob that he is registered as a target anywhere', async () => {
    const ada = await createUser()
    const bob = await createUser()

    await submitCrush({ userId: ada.id, targetPhoneInput: bob.phone, slotIndex: 1 })

    // No SMS was queued for Bob in any form.
    const bobSms = await db.smsMessage.count({ where: { toPhone: bob.phone } })
    expect(bobSms).toBe(0)

    // Bob can reach no endpoint that would reveal Ada. The only rows pointing
    // at Bob's number are Ada's own, and every read path filters by owner.
    const inbound = await db.crush.count({ where: { targetPhone: bob.phone } })
    expect(inbound).toBe(1)

    const bobView = await getSlots(bob.id)
    expect(JSON.stringify(bobView)).not.toContain(ada.phone)
    expect(JSON.stringify(bobView)).not.toContain(ada.phone.slice(-4))
  })

  it('reveals nothing when the previously-unregistered target signs up', async () => {
    const ada = await createUser()
    const bobPhone = fakePhone()

    await submitCrush({ userId: ada.id, targetPhoneInput: bobPhone, slotIndex: 1 })

    // Bob registers afterwards. Registering is not reciprocating, so he must
    // still see nothing at all.
    const bob = await createUser(bobPhone)

    expect(await getMatches(bob.id)).toEqual([])
    expect(await getSlots(bob.id)).toEqual([
      { slotIndex: 1, status: 'EMPTY', cooldownUntil: null, createdAt: null, matchedAt: null },
      { slotIndex: 2, status: 'EMPTY', cooldownUntil: null, createdAt: null, matchedAt: null },
      { slotIndex: 3, status: 'EMPTY', cooldownUntil: null, createdAt: null, matchedAt: null },
    ])
    expect(await matchSmsCount()).toBe(0)
    expect(await db.smsMessage.count({ where: { toPhone: bob.phone } })).toBe(0)

    // Matching still works afterwards, because the engine compares phone
    // numbers rather than user ids and so does not care that Ada's crush
    // predates Bob's registration.
    const result = await submitCrush({ userId: bob.id, targetPhoneInput: ada.phone, slotIndex: 1 })
    expect(result.status).toBe('MATCHED')

    expect(await getMatches(ada.id)).toHaveLength(1)
    expect((await getMatches(bob.id))[0]!.partnerPhone).toBe(ada.phone)
  })
})

describe('mutual matching', () => {
  it('creates exactly one match and two notifications on reciprocation', async () => {
    const ada = await createUser()
    const bob = await createUser()

    await submitCrush({ userId: ada.id, targetPhoneInput: bob.phone, slotIndex: 1 })
    const result = await submitCrush({ userId: bob.id, targetPhoneInput: ada.phone, slotIndex: 2 })

    expect(result.status).toBe('MATCHED')

    expect(await matchRowCount()).toBe(1)
    expect(await matchSmsCount()).toBe(2)

    const queued = await db.smsMessage.findMany({ where: { template: 'MATCH_NOTIFICATION' } })
    expect(queued).toHaveLength(2)
    expect(queued.map((m) => m.toPhone).sort()).toEqual([ada.phone, bob.phone].sort())
    for (const message of queued) {
      expect(message.body).toContain('You got a match on Find My Crush!')
      expect(message.status).toBe('QUEUED')
    }
  })

  it('marks both crushes as matched and holds the slots permanently', async () => {
    const ada = await createUser()
    const bob = await createUser()

    await submitCrush({ userId: ada.id, targetPhoneInput: bob.phone, slotIndex: 1 })
    await submitCrush({ userId: bob.id, targetPhoneInput: ada.phone, slotIndex: 1 })

    const crushes = await db.crush.findMany({ orderBy: { createdAt: 'asc' } })
    expect(crushes.every((c) => c.status === 'MATCHED')).toBe(true)
    expect(crushes.every((c) => c.matchedAt !== null)).toBe(true)

    // A matched slot is never released, even after the cooldown would have passed.
    await updateSetting('cooldownDays', 0, null)
    const slots = await getSlots(ada.id)
    expect(slots[0]!.status).toBe('MATCHED')

    await expect(
      submitCrush({ userId: ada.id, targetPhoneInput: fakePhone(), slotIndex: 1 }),
    ).rejects.toThrow(SubmitCrushError)
  })

  it('gives both sides a symmetric view of the match', async () => {
    const ada = await createUser()
    const bob = await createUser()

    await submitCrush({ userId: ada.id, targetPhoneInput: bob.phone, slotIndex: 1 })
    await submitCrush({ userId: bob.id, targetPhoneInput: ada.phone, slotIndex: 3 })

    const [adaMatches, bobMatches] = await Promise.all([getMatches(ada.id), getMatches(bob.id)])

    expect(adaMatches[0]!.id).toBe(bobMatches[0]!.id)
    expect(adaMatches[0]!.partnerPhone).toBe(bob.phone)
    expect(bobMatches[0]!.partnerPhone).toBe(ada.phone)
    expect(adaMatches[0]!.mySlotIndex).toBe(1)
    expect(bobMatches[0]!.mySlotIndex).toBe(3)
  })
})

describe('concurrency', () => {
  it('resolves simultaneous opposite submissions to one match and two notifications', async () => {
    const ada = await createUser()
    const bob = await createUser()

    // Both fire at once, in opposite directions. Neither can see the other's
    // uncommitted row, so the ordered advisory-lock protocol in matching.ts is
    // what prevents the match from being silently lost.
    const results = await Promise.all([
      submitCrush({ userId: ada.id, targetPhoneInput: bob.phone, slotIndex: 1 }),
      submitCrush({ userId: bob.id, targetPhoneInput: ada.phone, slotIndex: 1 }),
    ])

    const statuses = results.map((r) => r.status)
    expect(statuses.filter((s) => s === 'MATCHED')).toHaveLength(1)

    expect(await matchRowCount()).toBe(1)
    expect(await matchSmsCount()).toBe(2)

    expect(await getMatches(ada.id)).toHaveLength(1)
    expect(await getMatches(bob.id)).toHaveLength(1)
  })

  it('holds under a storm of concurrent opposite submissions', async () => {
    const ada = await createUser()
    const bob = await createUser()

    // Ten concurrent attempts in each direction, all racing for the same match.
    const attempts = [
      ...Array.from({ length: 10 }, () =>
        submitCrush({ userId: ada.id, targetPhoneInput: bob.phone, slotIndex: 1 }).catch(
          (e: unknown) => e,
        ),
      ),
      ...Array.from({ length: 10 }, () =>
        submitCrush({ userId: bob.id, targetPhoneInput: ada.phone, slotIndex: 1 }).catch(
          (e: unknown) => e,
        ),
      ),
    ]

    await Promise.all(attempts)

    // The database constraints are the source of truth here, not the app logic.
    expect(await matchRowCount()).toBe(1)
    expect(await matchSmsCount()).toBe(2)

    const messages = await db.smsMessage.findMany({ where: { template: 'MATCH_NOTIFICATION' } })
    expect(new Set(messages.map((m) => m.toPhone)).size).toBe(2)
  })

  it('rejects concurrent submissions into the same slot', async () => {
    const ada = await createUser()
    const first = fakePhone()
    const second = fakePhone()

    const outcomes = await Promise.allSettled([
      submitCrush({ userId: ada.id, targetPhoneInput: first, slotIndex: 1 }),
      submitCrush({ userId: ada.id, targetPhoneInput: second, slotIndex: 1 }),
    ])

    const fulfilled = outcomes.filter((o) => o.status === 'fulfilled')
    const rejected = outcomes.filter((o) => o.status === 'rejected')

    expect(fulfilled).toHaveLength(1)
    expect(rejected).toHaveLength(1)

    // Exactly one crush row exists in slot 1, and it belongs to the winner.
    const rows = await db.crush.findMany({ where: { userId: ada.id, slotIndex: 1 } })
    expect(rows).toHaveLength(1)
    expect([first, second]).toContain(rows[0]!.targetPhone)
  })

  it('lets a user fill several different slots concurrently', async () => {
    const ada = await createUser()
    const targets = [fakePhone(), fakePhone(), fakePhone()]

    const results = await Promise.all(
      targets.map((phone, index) =>
        submitCrush({ userId: ada.id, targetPhoneInput: phone, slotIndex: index + 1 }),
      ),
    )

    expect(results.every((r) => r.status === 'PENDING')).toBe(true)
    expect(await db.crush.count({ where: { userId: ada.id } })).toBe(3)
  })
})

describe('slot rules', () => {
  it('refuses to add your own number', async () => {
    const ada = await createUser()
    await expect(
      submitCrush({ userId: ada.id, targetPhoneInput: ada.phone, slotIndex: 1 }),
    ).rejects.toMatchObject({ code: 'SELF_CRUSH' })
    expect(await db.crush.count()).toBe(0)
  })

  it('rejects a slot index outside the configured range', async () => {
    const ada = await createUser()
    for (const slot of [0, 4, -1, 2.5]) {
      await expect(
        submitCrush({ userId: ada.id, targetPhoneInput: fakePhone(), slotIndex: slot }),
      ).rejects.toMatchObject({ code: 'SLOT_INVALID' })
    }
  })

  it('locks a slot for the cooldown and refuses a second submission', async () => {
    await updateSetting('cooldownDays', 7, null)
    const ada = await createUser()

    await submitCrush({ userId: ada.id, targetPhoneInput: fakePhone(), slotIndex: 1 })

    const locked = await submitCrush({
      userId: ada.id,
      targetPhoneInput: fakePhone(),
      slotIndex: 1,
    }).catch((e: unknown) => e)

    expect(locked).toBeInstanceOf(SubmitCrushError)
    expect((locked as SubmitCrushError).code).toBe('SLOT_LOCKED')
    expect((locked as SubmitCrushError).retryAt).toBeInstanceOf(Date)
  })

  it('freezes the cooldown at submission time when the setting later changes', async () => {
    await updateSetting('cooldownDays', 30, null)
    const ada = await createUser()

    await submitCrush({ userId: ada.id, targetPhoneInput: fakePhone(), slotIndex: 1 })
    const before = await db.crush.findFirstOrThrow({ where: { userId: ada.id } })

    await updateSetting('cooldownDays', 1, null)

    const after = await db.crush.findFirstOrThrow({ where: { userId: ada.id } })
    expect(after.cooldownUntil.getTime()).toBe(before.cooldownUntil.getTime())

    // Roughly 30 days out, not 1.
    const daysOut = (after.cooldownUntil.getTime() - Date.now()) / 86_400_000
    expect(daysOut).toBeGreaterThan(29)
  })

  it('refuses the same live target in two different slots', async () => {
    const ada = await createUser()
    const target = fakePhone()

    await submitCrush({ userId: ada.id, targetPhoneInput: target, slotIndex: 1 })

    const dup = await submitCrush({
      userId: ada.id,
      targetPhoneInput: target,
      slotIndex: 2,
    }).catch((e: unknown) => e)

    expect((dup as SubmitCrushError).code).toBe('DUPLICATE_TARGET')
  })

  it('allows re-submitting a target after its crush expired', async () => {
    await updateSetting('cooldownDays', 0, null)
    const ada = await createUser()
    const target = fakePhone()

    await submitCrush({ userId: ada.id, targetPhoneInput: target, slotIndex: 1 })
    await submitCrush({ userId: ada.id, targetPhoneInput: target, slotIndex: 2 })

    const rows = await db.crush.findMany({ where: { userId: ada.id }, orderBy: { createdAt: 'asc' } })
    expect(rows).toHaveLength(2)
    expect(rows[0]!.status).toBe('EXPIRED')
    expect(rows[1]!.status).toBe('ACTIVE')
  })
})

describe('cooldown expiry', () => {
  it('does not match a reciprocal submission against an expired crush', async () => {
    const ada = await createUser()
    const bob = await createUser()

    // Ada's crush on Bob is already past its cooldown.
    await seedCrush({
      userId: ada.id,
      slotIndex: 1,
      targetPhone: bob.phone,
      status: 'ACTIVE',
      cooldownUntil: new Date(Date.now() - 1000),
    })

    const result = await submitCrush({ userId: bob.id, targetPhoneInput: ada.phone, slotIndex: 1 })

    expect(result.status).toBe('PENDING')
    expect(await matchRowCount()).toBe(0)
    expect(await matchSmsCount()).toBe(0)
  })

  it('expireStaleCrushes retires only lapsed ACTIVE rows', async () => {
    const ada = await createUser()

    await seedCrush({
      userId: ada.id,
      slotIndex: 1,
      targetPhone: fakePhone(),
      cooldownUntil: new Date(Date.now() - 60_000),
    })
    await seedCrush({
      userId: ada.id,
      slotIndex: 2,
      targetPhone: fakePhone(),
      cooldownUntil: new Date(Date.now() + 60_000),
    })
    await seedCrush({
      userId: ada.id,
      slotIndex: 3,
      targetPhone: fakePhone(),
      status: 'MATCHED',
      cooldownUntil: new Date(Date.now() - 60_000),
    })

    expect(await expireStaleCrushes()).toBe(1)

    const rows = await db.crush.findMany({ where: { userId: ada.id }, orderBy: { slotIndex: 'asc' } })
    expect(rows[0]!.status).toBe('EXPIRED')
    expect(rows[1]!.status).toBe('ACTIVE')
    expect(rows[2]!.status).toBe('MATCHED')
  })

  it('is idempotent across repeated sweeps', async () => {
    const ada = await createUser()
    await seedCrush({
      userId: ada.id,
      slotIndex: 1,
      targetPhone: fakePhone(),
      cooldownUntil: new Date(Date.now() - 60_000),
    })

    expect(await expireStaleCrushes()).toBe(1)
    expect(await expireStaleCrushes()).toBe(0)
  })

  it('reports a slot as free once its cooldown lapses, without needing the sweep', async () => {
    await updateSetting('cooldownDays', 0, null)
    const ada = await createUser()

    await submitCrush({ userId: ada.id, targetPhoneInput: fakePhone(), slotIndex: 1 })

    const slots = await getSlots(ada.id)
    expect(slots[0]!.cooldownUntil).toBeNull()
    expect(slots[0]!.status).toBe('ACTIVE')
  })
})

describe('rate limiting', () => {
  it('stops a user after the configured number of submissions in a day', async () => {
    await updateSetting('cooldownDays', 0, null)
    await updateSetting('crushMaxPerDayPerUser', 3, null)
    const ada = await createUser()

    for (let i = 0; i < 3; i += 1) {
      await submitCrush({
        userId: ada.id,
        targetPhoneInput: fakePhone(),
        slotIndex: (i % 3) + 1,
      })
    }

    const blocked = await submitCrush({
      userId: ada.id,
      targetPhoneInput: fakePhone(),
      slotIndex: 1,
    }).catch((e: unknown) => e)

    expect((blocked as SubmitCrushError).code).toBe('RATE_LIMITED')
  })
})

describe('blocked and inactive accounts', () => {
  it('refuses a crush aimed at a blocked account', async () => {
    const ada = await createUser()
    const bob = await createUser()
    await db.user.update({ where: { id: bob.id }, data: { status: 'BLOCKED' } })

    const result = await submitCrush({
      userId: ada.id,
      targetPhoneInput: bob.phone,
      slotIndex: 1,
    }).catch((e: unknown) => e)

    expect((result as SubmitCrushError).code).toBe('TARGET_BLOCKED')
  })

  it('refuses a submission from a blocked account', async () => {
    const ada = await createUser()
    await db.user.update({ where: { id: ada.id }, data: { status: 'BLOCKED' } })

    await expect(
      submitCrush({ userId: ada.id, targetPhoneInput: fakePhone(), slotIndex: 1 }),
    ).rejects.toThrow(SubmitCrushError)
  })

  it('links pending crushes to a user on registration', async () => {
    const ada: TestUser = await createUser()
    const bobPhone = fakePhone()

    await submitCrush({ userId: ada.id, targetPhoneInput: bobPhone, slotIndex: 1 })

    const unlinked = await db.crush.findFirstOrThrow({ where: { userId: ada.id } })
    expect(unlinked.targetUserId).toBeNull()

    const bob = await createUser(bobPhone)
    const linked = await db.crush.findFirstOrThrow({ where: { userId: ada.id } })
    expect(linked.targetUserId).toBe(bob.id)
  })
})