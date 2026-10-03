import { hashPin } from '@/lib/crypto'
import { db } from '@/lib/db'
import { invalidateSettingsCache, seedDefaultSettings } from '@/lib/settings'
import { linkCrushesToNewUser } from '@/lib/matching'

const TABLES = [
  'audit_logs',
  'sms_messages',
  'matches',
  'crushes',
  'otps',
  'sessions',
  'app_settings',
  'rate_limits',
  'users',
] as const

/**
 * Wipes every table and restores the default settings.
 *
 * Used before each integration test so cases are independent. Cascading TRUNCATE
 * handles the foreign keys, and `RESTART IDENTITY` keeps uuid generation
 * independent of prior test data.
 */
export async function resetDatabase(): Promise<void> {
  await db.$executeRawUnsafe(
    `TRUNCATE TABLE ${TABLES.map((t) => `"${t}"`).join(', ')} RESTART IDENTITY CASCADE`,
  )
  invalidateSettingsCache()
  await seedDefaultSettings()
}

let counter = 0

/** Distinct, obviously-fake Indian mobile numbers. */
export function fakePhone(): string {
  counter += 1
  // 9xxxxxxxxx keeps the first digit in the valid 6-9 range.
  const body = String(9_000_000_000 + counter * 7 + Math.floor(Math.random() * 5))
  return `+91${body.slice(0, 10)}`
}

export interface TestUser {
  id: string
  phone: string
  pin: string
}

export async function createUser(phone = fakePhone(), pin = '1234'): Promise<TestUser> {
  const pinHash = await hashPin(pin)
  const user = await db.user.create({
    data: {
      phone,
      phoneLast2: phone.slice(-2),
      pinHash,
      ageVerifiedAt: new Date(),
      termsAcceptedAt: new Date(),
      privacyAcceptedAt: new Date(),
    },
    select: { id: true, phone: true },
  })

  await linkCrushesToNewUser(user.id, user.phone)

  return { ...user, pin }
}

export async function createAdminUser(phone = fakePhone(), pin = '0000'): Promise<TestUser> {
  const pinHash = await hashPin(pin)
  const user = await db.user.create({
    data: {
      phone,
      phoneLast2: phone.slice(-2),
      pinHash,
      isAdmin: true,
      ageVerifiedAt: new Date(),
      termsAcceptedAt: new Date(),
      privacyAcceptedAt: new Date(),
    },
    select: { id: true, phone: true },
  })
  return { ...user, pin }
}

/**
 * Creates a raw crush row without going through the engine.
 *
 * Used to set up the "already added me" half of a match without the ordering
 * that `submitCrush` would impose.
 */
export async function seedCrush(input: {
  userId: string
  slotIndex: number
  targetPhone: string
  status?: 'ACTIVE' | 'MATCHED' | 'EXPIRED'
  cooldownUntil?: Date
}) {
  return db.crush.create({
    data: {
      userId: input.userId,
      slotIndex: input.slotIndex,
      targetPhone: input.targetPhone,
      status: input.status ?? 'ACTIVE',
      cooldownUntil: input.cooldownUntil ?? new Date(Date.now() + 30 * 86_400_000),
    },
  })
}

export async function closeDb(): Promise<void> {
  await db.$disconnect()
}