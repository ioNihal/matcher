import 'dotenv/config'
import { z } from 'zod'
import { db } from '../src/lib/db'
import { hashPassword } from '../src/lib/crypto'

const adminInputSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(12).max(128),
})

async function main() {
  if (process.env.ADMIN_PROVISION_CONFIRM !== 'CREATE_ADMIN') {
    throw new Error('Set ADMIN_PROVISION_CONFIRM=CREATE_ADMIN to create an administrator.')
  }

  const { email, password } = adminInputSchema.parse({
    email: process.env.ADMIN_EMAIL,
    password: process.env.ADMIN_PASSWORD,
  })

  const existing = await db.adminAccount.findUnique({ where: { email }, select: { id: true } })
  if (existing) throw new Error('An administrator with that email already exists.')

  const passwordHash = await hashPassword(password)
  await db.adminAccount.create({ data: { email, passwordHash } })
  console.log(`Created administrator account: ${email}`)
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'Could not create the admin account.')
    process.exitCode = 1
  })
  .finally(async () => {
    await db.$disconnect()
  })