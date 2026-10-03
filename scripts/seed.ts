/**
 * Seeds a usable local environment.
 *
 * Idempotent: safe to run repeatedly. Creates the settings rows, an admin account
 * from BOOTSTRAP_ADMIN_PHONE/PIN if provided, and a handful of fake users with
 * crushes and a match or two so the dashboard and admin screens have something to
 * show.
 *
 *   npm run db:seed
 *
 * Never run against production. It requires NODE_ENV to be unset or not
 * "production" and refuses to invent real-looking phone numbers.
 */
import 'dotenv/config'
import { db } from '../src/lib/db'
import { hashPin } from '../src/lib/crypto'
import { normalizeIndianPhone, phoneLastTwo } from '../src/lib/phone'
import { invalidateSettingsCache, seedDefaultSettings } from '../src/lib/settings'
import { submitCrush } from '../src/lib/matching'

function assertNotProduction(): void {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to seed a production database.')
  }
}

/**
 * Obviously-fake numbers in the reserved-looking 90000xxxxx range.
 *
 * Deliberately not sequential from a real prefix: if a seeded row ever escaped
 * into a production database, these could not collide with or be confused for a
 * genuine subscriber number.
 */
function fakePhone(index: number): string {
  // +91 followed by exactly ten digits, as the normalizer enforces.
  return `+91900000${String(index).padStart(4, '0')}`
}

async function upsertUser(phone: string, pin: string, isAdmin = false): Promise<string> {
  const normalized = normalizeIndianPhone(phone)
  const now = new Date()
  const pinHash = await hashPin(pin)

  const user = await db.user.upsert({
    where: { phone: normalized },
    create: {
      phone: normalized,
      phoneLast2: phoneLastTwo(normalized),
      pinHash,
      isAdmin,
      ageVerifiedAt: now,
      termsAcceptedAt: now,
      privacyAcceptedAt: now,
    },
    // Deliberately does not update `pinHash`: re-seeding should not silently
    // change the password of an account someone is already using locally.
    update: { isAdmin },
    select: { id: true },
  })

  return user.id
}

async function main() {
  assertNotProduction()
  await seedDefaultSettings()
  invalidateSettingsCache()

  const report: Record<string, string | number> = {
    settings: 'seeded',
    admin: 'skipped (set BOOTSTRAP_ADMIN_PHONE and BOOTSTRAP_ADMIN_PIN)',
    demoUsers: 0,
    crushes: 0,
    matches: 0,
  }

  if (process.env.BOOTSTRAP_ADMIN_PHONE && process.env.BOOTSTRAP_ADMIN_PIN) {
    await upsertUser(process.env.BOOTSTRAP_ADMIN_PHONE, process.env.BOOTSTRAP_ADMIN_PIN, true)
    report.admin = `${process.env.BOOTSTRAP_ADMIN_PHONE} (PIN ${process.env.BOOTSTRAP_ADMIN_PIN})`
  }

  const PIN = '1234'
  const demoPhones = Array.from({ length: 6 }, (_, index) => fakePhone(index + 1))
  const demoUsers: string[] = []

  for (const phone of demoPhones) {
    demoUsers.push(await upsertUser(phone, PIN))
  }
  report.demoUsers = demoUsers.length

  // Slots are one-shot: a filled slot cannot be re-submitted, and a matched one is
  // held forever. So seeding crushes is only possible on a fresh set of demo users.
  // Re-running is therefore a no-op here rather than an error.
  const existingCrushes = await db.crush.count({ where: { userId: { in: demoUsers } } })

  if (existingCrushes > 0) {
    report.crushes = `skipped (demo users already hold ${existingCrushes} crushes)`
    report.matches = await db.match.count({
      where: { OR: [{ userLowId: { in: demoUsers } }, { userHighId: { in: demoUsers } }] },
    })
  } else {
    // Reciprocal pairs, so the matches screen is populated rather than empty.
    const pairs: Array<[number, number]> = [
      [0, 1],
      [2, 3],
    ]

    for (const [a, b] of pairs) {
      await submitCrush({ userId: demoUsers[a]!, targetPhoneInput: demoPhones[b]!, slotIndex: 1 })
      await submitCrush({ userId: demoUsers[b]!, targetPhoneInput: demoPhones[a]!, slotIndex: 1 })
    }

    // Some one-sided entries, which are the interesting case to look at in the admin
    // crush list: they must stay invisible to their targets.
    await submitCrush({
      userId: demoUsers[4]!,
      targetPhoneInput: demoPhones[5]!,
      slotIndex: 1,
    })

    // Counted from the database rather than from the submission results: the first
    // half of a pair is still PENDING at the moment it returns, so its result can
    // never report the match the second half creates.
    report.matches = await db.match.count({
      where: { OR: [{ userLowId: { in: demoUsers } }, { userHighId: { in: demoUsers } }] },
    })
    report.crushes = await db.crush.count({ where: { userId: { in: demoUsers } } })
  }

  await db.$disconnect()

  console.log('\nSeed complete\n-----------')
  for (const [key, value] of Object.entries(report)) {
    console.log(`${key.padEnd(10)} ${value}`)
  }  console.log(`\nAll demo users use PIN ${PIN}.`)
  console.log('Mock SMS is in the terminal and at GET /api/dev/sms\n')
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
