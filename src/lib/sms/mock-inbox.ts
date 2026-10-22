import 'server-only'
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { db } from '@/lib/db'
import { env, isProduction, mockSmsEnabled } from '@/lib/env'

/**
 * Inbox for the mock SMS provider.
 *
 * Development uses process memory; explicitly enabled Vercel Preview deployments
 * persist encrypted message bodies so serverless instances share the inbox. Access
 * is only through the admin-authenticated dashboard API.
 */

export interface MockSmsEntry {
  id: string
  at: string
  toMasked: string
  body: string
  kind: 'OTP' | 'MATCH'
  purpose: string
}

const MAX_ENTRIES = 100

// Survives Next.js dev-server module reloads via globalThis.
const globalForInbox = globalThis as unknown as { __fmcMockSms?: MockSmsEntry[] }

const inbox: MockSmsEntry[] = globalForInbox.__fmcMockSms ?? []

if (!globalForInbox.__fmcMockSms) globalForInbox.__fmcMockSms = inbox

const encryptionKey = createHash('sha256')
  .update(env.PREVIEW_MOCK_SMS_KEY || env.OTP_PEPPER)
  .digest()

function encryptBody(body: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', encryptionKey, iv)
  const encrypted = Buffer.concat([cipher.update(body, 'utf8'), cipher.final()])
  return `${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${encrypted.toString('base64url')}`
}

function decryptBody(value: string): string {
  const [ivValue, tagValue, encryptedValue] = value.split('.')
  if (!ivValue || !tagValue || !encryptedValue) throw new Error('Invalid encrypted mock SMS body')
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey, Buffer.from(ivValue, 'base64url'))
  decipher.setAuthTag(Buffer.from(tagValue, 'base64url'))
  return Buffer.concat([
    decipher.update(Buffer.from(encryptedValue, 'base64url')),
    decipher.final(),
  ]).toString('utf8')
}

function maskRecipient(phone: string): string {
  return phone.replace(/\d(?=\d{4})/g, '•')
}

export async function recordMockSms(input: {
  to: string
  body: string
  kind: MockSmsEntry['kind']
  purpose: string
}): Promise<void> {
  const toMasked = maskRecipient(input.to)

  if (isProduction) {
    if (!mockSmsEnabled) return

    await db.mockSmsInboxMessage.create({
      data: {
        toMasked,
        bodyEncrypted: encryptBody(input.body),
        kind: input.kind,
        purpose: input.purpose,
      },
    })
    await db.mockSmsInboxMessage.deleteMany({
      where: { createdAt: { lt: new Date(Date.now() - 86_400_000) } },
    })
    const overflow = await db.mockSmsInboxMessage.findMany({
      orderBy: { createdAt: 'desc' },
      skip: 100,
      select: { id: true },
    })
    if (overflow.length) {
      await db.mockSmsInboxMessage.deleteMany({ where: { id: { in: overflow.map(({ id }) => id) } } })
    }
    return
  }

  inbox.unshift({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    at: new Date().toISOString(),
    toMasked,
    body: input.body,
    kind: input.kind,
    purpose: input.purpose,
  })

  if (inbox.length > MAX_ENTRIES) inbox.length = MAX_ENTRIES
}

export async function readMockSms(limit = 25): Promise<MockSmsEntry[]> {
  if (isProduction) {
    if (!mockSmsEnabled) return []
    const messages = await db.mockSmsInboxMessage.findMany({
      orderBy: { createdAt: 'desc' },
      take: limit,
    })
    return messages.map((message) => ({
      id: message.id,
      at: message.createdAt.toISOString(),
      toMasked: message.toMasked,
      body: decryptBody(message.bodyEncrypted),
      kind: message.kind as MockSmsEntry['kind'],
      purpose: message.purpose,
    }))
  }
  return inbox.slice(0, limit)
}

export async function clearMockSms(): Promise<void> {
  if (isProduction) {
    if (mockSmsEnabled) await db.mockSmsInboxMessage.deleteMany()
    return
  }
  inbox.length = 0
}