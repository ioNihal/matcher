import 'server-only'
import { db } from './db'

/**
 * Operational dashboard queries.
 *
 * Isolated from the user-facing route handlers because this is the one part of
 * the codebase that can read phone numbers and one-sided crushes in bulk. The
 * privacy model says that access is legitimate for an operator and forbidden
 * everywhere else, so the surface is kept small and obvious rather than spread
 * across the app.
 */

export async function getStats() {
  const dayAgo = new Date(Date.now() - 86_400_000)
  const weekAgo = new Date(Date.now() - 7 * 86_400_000)

  const [
    totalUsers,
    activeUsers,
    blockedUsers,
    newUsers24h,
    newUsers7d,
    totalCrushes,
    activeCrushes,
    totalMatches,
    matches24h,
    smsTotal,
    smsSent,
    smsFailed,
    smsQueued,
    otpRows,
  ] = await db.$transaction([
    db.user.count(),
    db.user.count({ where: { status: 'ACTIVE' } }),
    db.user.count({ where: { status: 'BLOCKED' } }),
    db.user.count({ where: { createdAt: { gte: dayAgo } } }),
    db.user.count({ where: { createdAt: { gte: weekAgo } } }),
    db.crush.count(),
    db.crush.count({ where: { status: 'ACTIVE' } }),
    db.match.count(),
    db.match.count({ where: { createdAt: { gte: dayAgo } } }),
    db.smsMessage.count(),
    db.smsMessage.count({ where: { status: 'SENT' } }),
    db.smsMessage.count({ where: { status: 'FAILED' } }),
    db.smsMessage.count({ where: { status: 'QUEUED' } }),
    db.otp.count(),
  ])

  // The conversion metric that actually matters: of everyone who put a number in,
  // how many ended up matched.
  const conversionRate = totalCrushes === 0 ? 0 : Math.round((totalMatches / totalCrushes) * 1000) / 10

  return {
    users: { total: totalUsers, active: activeUsers, blocked: blockedUsers, new24h: newUsers24h, new7d: newUsers7d },
    crushes: { total: totalCrushes, active: activeCrushes },
    matches: { total: totalMatches, last24h: matches24h },
    sms: { total: smsTotal, sent: smsSent, failed: smsFailed, queued: smsQueued },
    otpRows,
    conversionRate,
  }
}

export async function listUsers(input: {
  status: 'ACTIVE' | 'BLOCKED' | 'DELETED'
  query: string
  page: number
  perPage: number
}) {
  const where = {
    status: input.status,
    // Search by suffix only in practice, but the operator can paste a full number
    // and it will still match, because the stored form is a plain string.
    ...(input.query ? { phone: { contains: input.query } } : {}),
  }

  const [rows, total] = await Promise.all([
    db.user.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (input.page - 1) * input.perPage,
      take: input.perPage,
      select: {
        id: true,
        phone: true,
        phoneLast2: true,
        status: true,
        isAdmin: true,
        failedLogins: true,
        lockedUntil: true,
        createdAt: true,
        lastLoginAt: true,
        _count: { select: { crushes: true, sessions: true } },
      },
    }),
    db.user.count({ where }),
  ])

  return { rows, total }
}

export async function listCrushes(input: { page: number; perPage: number }) {
  const [rows, total] = await Promise.all([
    db.crush.findMany({
      orderBy: { createdAt: 'desc' },
      skip: (input.page - 1) * input.perPage,
      take: input.perPage,
      select: {
        id: true,
        slotIndex: true,
        targetPhone: true,
        targetUserId: true,
        status: true,
        cooldownUntil: true,
        createdAt: true,
        matchedAt: true,
        user: { select: { id: true, phone: true, status: true } },
      },
    }),
    db.crush.count(),
  ])

  return { rows, total }
}

export async function listMatches(input: { page: number; perPage: number }) {
  const [rows, total] = await Promise.all([
    db.match.findMany({
      orderBy: { createdAt: 'desc' },
      skip: (input.page - 1) * input.perPage,
      take: input.perPage,
      select: {
        id: true,
        createdAt: true,
        crushLow: { select: { targetPhone: true } },
        crushHigh: { select: { targetPhone: true } },
        userLow: { select: { phone: true } },
        userHigh: { select: { phone: true } },
        _count: { select: { smsMessages: true } },
      },
    }),
    db.match.count(),
  ])

  return { rows, total }
}

export async function listSmsMessages(input: {
  status?: 'QUEUED' | 'SENT' | 'FAILED' | 'SKIPPED'
  page: number
  perPage: number
}) {
  const where = input.status ? { status: input.status } : {}

  const [rows, total] = await Promise.all([
    db.smsMessage.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (input.page - 1) * input.perPage,
      take: input.perPage,
      select: {
        id: true,
        toPhone: true,
        template: true,
        status: true,
        attempts: true,
        provider: true,
        providerMsgId: true,
        lastError: true,
        createdAt: true,
        sentAt: true,
      },
    }),
    db.smsMessage.count({ where }),
  ])

  return { rows, total }
}
