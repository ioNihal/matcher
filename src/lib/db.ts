import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@/generated/prisma/client'
import { env, isProduction } from './env'

function createPrismaClient(): PrismaClient {
  const adapter = new PrismaPg({
    connectionString: env.DATABASE_URL,
    // Serverless platforms open many short-lived functions concurrently.
    // A small pool per instance keeps total connections bounded.
    max: 5,
    // Drop idle clients quickly so pooled infra reclaims connections fast.
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  })

  return new PrismaClient({
    adapter,
    log: isProduction ? ['error'] : ['error', 'warn'],
  })
}

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
}

// Next.js dev server reloads modules on every change. Without caching the
// client on globalThis we would leak a new connection pool on each reload.
export const db = globalForPrisma.prisma ?? createPrismaClient()

if (!isProduction) globalForPrisma.prisma = db

export type { PrismaClient }