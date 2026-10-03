import { z } from 'zod'
import { ApiError, jsonOk, parseJson, route } from '@/lib/api'
import { requireAdmin } from '@/lib/session'
import { listUsers } from '@/lib/admin'
import { recordAudit } from '@/lib/audit'
import { beginMutation } from '@/lib/http'
import { db } from '@/lib/db'
import { formatPhoneForDisplay } from '@/lib/phone'

export const runtime = 'nodejs'

const adminActionSchema = z.object({
  userId: z.string().min(1, 'userId is required'),
  action: z.enum(['block', 'unblock', 'erase']),
  /** Required for `erase`: an irreversible action needs an explicit confirmation. */
  confirm: z.boolean().optional(),
})

export const GET = route(async (request: Request) => {
  await requireAdmin()

  const url = new URL(request.url)
  const page = Number(url.searchParams.get('page') ?? '1') || 1
  const perPage = Math.min(Number(url.searchParams.get('perPage') ?? '50') || 50, 100)
  const status = (url.searchParams.get('status') ?? 'ACTIVE') as 'ACTIVE' | 'BLOCKED' | 'DELETED'
  const query = url.searchParams.get('query') ?? ''

  const { rows, total } = await listUsers({ status, query, page, perPage })

  return jsonOk({
    users: rows.map((row) => ({
      ...row,
      // Admin display form. This is one of only two places a full number is shown;
      // the other is a mutual match, where the user supplied it themselves.
      phoneDisplay: formatPhoneForDisplay(row.phone),
    })),
    total,
    page,
    perPage,
  })
})

/**
 * Blocks, unblocks, or erases an account.
 *
 * Every branch refuses to touch another administrator, so a compromised
 * low-privilege operator session cannot escalate to full control of the platform.
 */
export const PATCH = route(async (request: Request) => {
  const { ipHash } = await beginMutation()
  const admin = await requireAdmin()
  const { userId, action, confirm } = await parseJson(request, adminActionSchema)

  const target = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, isAdmin: true, status: true },
  })
  if (!target) throw ApiError.notFound('No such user')

  if (target.id === admin.id) {
    throw ApiError.badRequest('You cannot change your own account status')
  }
  if (target.isAdmin) {
    throw ApiError.forbidden('Another administrator account cannot be modified here')
  }

  if (action === 'block') {
    const user = await db.user.update({
      where: { id: userId },
      data: { status: 'BLOCKED', lockedUntil: new Date() },
      select: { id: true, status: true },
    })

    // Blocking must take effect immediately, not at session expiry.
    await db.session.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    })

    await recordAudit({ actorId: admin.id, action: 'user.blocked', entity: 'user', entityId: userId, ipHash })
    return jsonOk(user)
  }

  if (action === 'unblock') {
    const user = await db.user.update({
      where: { id: userId },
      data: { status: 'ACTIVE', failedLogins: 0, lockedUntil: null },
      select: { id: true, status: true },
    })

    await recordAudit({ actorId: admin.id, action: 'user.unblocked', entity: 'user', entityId: userId, ipHash })
    return jsonOk(user)
  }

  if (confirm !== true) {
    throw ApiError.badRequest(
      'Erasing an account destroys its data and every match it is part of. Re-send with confirm=true.',
      'CONFIRMATION_REQUIRED',
    )
  }

  const { anonymizeUser } = await import('@/lib/account')
  await anonymizeUser(userId, admin.id)

  return jsonOk({ id: userId, status: 'DELETED' })
})
