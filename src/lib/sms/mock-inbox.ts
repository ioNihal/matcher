/**
 * In-memory inbox for the mock SMS provider.
 *
 * Exists purely so a developer can read OTPs and match notifications without
 * digging through terminal scrollback. The dev-only route that exposes it is
 * gated on `devToolsEnabled`, which is impossible in production, and nothing
 * here is ever persisted or shipped.
 */

export interface MockSmsEntry {
  id: string
  at: string
  to: string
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

export function recordMockSms(input: {
  to: string
  body: string
  kind: MockSmsEntry['kind']
  purpose: string
}): void {
  const masked = input.to.replace(/\d(?=\d{4})/g, '•')

  inbox.unshift({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    at: new Date().toISOString(),
    to: input.to,
    toMasked: masked,
    body: input.body,
    kind: input.kind,
    purpose: input.purpose,
  })

  if (inbox.length > MAX_ENTRIES) inbox.length = MAX_ENTRIES
}

export function readMockSms(limit = 25): MockSmsEntry[] {
  return inbox.slice(0, limit)
}

export function clearMockSms(): void {
  inbox.length = 0
}