import 'server-only'
import { db } from './db'
import { logger } from './logger'
import type { Prisma } from '@/generated/prisma/client'

export interface AuditEntry {
  actorId: string | null
  adminActorId?: string | null
  action: string
  entity?: string
  entityId?: string
  metadata?: Record<string, unknown>
  /**
   * Pre-hashed client IP. Passed in by route handlers so this module does not read
   * `next/headers`, which throws outside a request scope and would make the audit
   * trail unusable from scripts and seed data.
   */
  ipHash?: string | null
}

/**
 * Records an administrative or security-relevant action.
 *
 * Deliberately never throws: losing an audit row must not fail the operation the
 * operator actually asked for. Failures are logged instead.
 *
 * The logger already redacts phone numbers and drops anything whose key looks
 * like a credential, so passing raw values into `metadata` is safe.
 */
export async function recordAudit(entry: AuditEntry): Promise<void> {
  try {
    await db.auditLog.create({
      data: {
        actorId: entry.actorId,
        adminActorId: entry.adminActorId ?? null,
        action: entry.action,
        entity: entry.entity ?? null,
        entityId: entry.entityId ?? null,
        metadata: entry.metadata as Prisma.InputJsonValue | undefined,
        ipHash: entry.ipHash ?? null,
      },
    })
  } catch (error) {
    logger.error('Failed to write an audit log entry', {
      action: entry.action,
      entityId: entry.entityId,
      error,
    })
  }
}