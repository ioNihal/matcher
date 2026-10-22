import { hash as argonHash, verify as argonVerify } from '@node-rs/argon2'
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { env } from './env'

// ---------------------------------------------------------------------------
// PIN hashing
// ---------------------------------------------------------------------------

/**
 * A 4-digit PIN is only 10,000 possible values, so hashing is not what stops
 * an attacker — the account lockout in `session.ts` is. Argon2id is used anyway
 * so that a leaked database cannot be brute-forced offline at speed.
 *
 * Cost parameters follow the OWASP Password Storage Cheat Sheet baseline.
 * The algorithm and version are left at the library defaults, which are already
 * argon2id v19; they are declared as ambient `const enum`s upstream and cannot
 * be referenced under `isolatedModules`.
 */
const ARGON_OPTIONS = {
  // KiB. 19 MiB is the OWASP minimum for argon2id.
  memoryCost: 19_456,
  // Passes. 2 is the OWASP minimum.
  timeCost: 2,
  outputLen: 32,
  // Threads. 1 keeps memory usage predictable under concurrent requests.
  parallelism: 1,
} as const

export async function hashPassword(password: string): Promise<string> {
  return argonHash(password, ARGON_OPTIONS)
}

export async function verifyPassword(password: string, passwordHash: string): Promise<boolean> {
  try {
    return await argonVerify(passwordHash, password, ARGON_OPTIONS)
  } catch {
    // A malformed hash must read as "wrong password", never as a server error that
    // distinguishes it from a real account.
    return false
  }
}

export const hashPin = hashPassword
export const verifyPin = verifyPassword

export function isValidPinFormat(pin: string): boolean {
  return /^\d{4}$/.test(pin)
}

// ---------------------------------------------------------------------------
// One-time passwords
// ---------------------------------------------------------------------------

/** Cryptographically uniform 6-digit code, zero-padded. */
export function generateOtp(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, '0')
}

/**
 * HMAC of the code, bound to the phone number and purpose.
 *
 * Binding the purpose stops a code issued for registration from being replayed
 * as a PIN reset, and binding the phone stops a code for one number being tried
 * against another. A plain SHA-256 would be guessable in microseconds because
 * there are only a million candidates; the pepper makes that infeasible.
 */
export function hashOtp(phone: string, purpose: string, code: string): string {
  return createHmac('sha256', env.OTP_PEPPER)
    .update(`${phone}|${purpose}|${code}`)
    .digest('hex')
}

export function verifyOtpHash(
  phone: string,
  purpose: string,
  code: string,
  expectedHash: string,
): boolean {
  const actual = hashOtp(phone, purpose, code)
  return safeEqualHex(actual, expectedHash)
}

/**
 * Proves a code was redeemed, for the handoff into the next step of a flow.
 *
 * Verifying an OTP and then acting on it are two separate HTTP requests, so
 * something has to carry the proof between them. Without it, `registerAccount`
 * would be reachable by anyone who guessed a phone number, which would make the
 * whole verification step decorative.
 *
 * The token is a signed, self-contained assertion rather than a database row:
 * it cannot be forged without `OTP_PEPPER`, it is bound to one phone number and
 * one purpose, and it expires quickly so a leaked token has little value.
 */
const VERIFICATION_TOKEN_TTL_MS = 15 * 60 * 1000

export interface VerificationTokenClaims {
  phone: string
  purpose: string
  otpId: string
  /** Epoch milliseconds. */
  expiresAt: number
}

export function issueVerificationToken(
  claims: Omit<VerificationTokenClaims, 'expiresAt'> & { expiresAt?: number },
): string {
  const expiresAt = claims.expiresAt ?? Date.now() + VERIFICATION_TOKEN_TTL_MS
  const payload = [claims.phone, claims.purpose, claims.otpId, String(expiresAt)].join('|')
  const signature = createHmac('sha256', env.OTP_PEPPER)
    .update(`vtoken|${payload}`)
    .digest('hex')
  return `${Buffer.from(payload, 'utf8').toString('base64url')}.${signature}`
}

/**
 * Validates a verification token against the phone number and purpose the caller
 * is claiming to act for. Returns the claims, or null if anything is wrong.
 *
 * Any failure returns null rather than throwing: a caller passing a garbage or
 * expired token is an ordinary client mistake, not an exceptional condition.
 */
export function readVerificationToken(
  token: string | undefined | null,
  expectedPhone: string,
  expectedPurpose: string,
): VerificationTokenClaims | null {
  if (typeof token !== 'string') return null

  const separator = token.lastIndexOf('.')
  if (separator <= 0) return null

  const encodedPayload = token.slice(0, separator)
  const signature = token.slice(separator + 1)

  let payload: string
  try {
    payload = Buffer.from(encodedPayload, 'base64url').toString('utf8')
  } catch {
    return null
  }

  const expectedSignature = createHmac('sha256', env.OTP_PEPPER)
    .update(`vtoken|${payload}`)
    .digest('hex')

  if (!safeEqualHex(signature, expectedSignature)) return null

  // A phone number never contains "|", so the payload is unambiguously splittable.
  const parts = payload.split('|')
  if (parts.length !== 4) return null

  const [phone, purpose, otpId, expiresAtRaw] = parts as [string, string, string, string]
  const expiresAt = Number(expiresAtRaw)
  if (!Number.isFinite(expiresAt)) return null

  // Constant-time comparison of the bound values, so a token cannot be probed.
  if (!safeEqualHex(phone, expectedPhone)) return null
  if (!safeEqualHex(purpose, expectedPurpose)) return null

  if (expiresAt <= Date.now()) return null

  return { phone, purpose, otpId, expiresAt }
}

// ---------------------------------------------------------------------------
// Session tokens
// ---------------------------------------------------------------------------

/**
 * 32 bytes of entropy, base64url encoded. The raw value goes into an httpOnly
 * cookie; only its SHA-256 digest is stored, so a database dump cannot be
 * replayed as a login.
 */
export function generateSessionToken(): string {
  return randomBytes(32).toString('base64url')
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

// ---------------------------------------------------------------------------
// IP handling
// ---------------------------------------------------------------------------

/**
 * IPs are personal data under the DPDP Act 2023 and are not needed in
 * plaintext — only for rate limiting and abuse investigation. Store an HMAC so
 * buckets stay stable across requests but the original address is not retained.
 */
export function hashIp(ip: string | null | undefined): string | null {
  if (!ip) return null
  return createHmac('sha256', env.SESSION_SECRET).update(ip).digest('hex').slice(0, 64)
}

// ---------------------------------------------------------------------------
// Comparison
// ---------------------------------------------------------------------------

/** Constant-time string comparison that tolerates length mismatches. */
export function safeEqualHex(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false
  const bufA = Buffer.from(a, 'utf8')
  const bufB = Buffer.from(b, 'utf8')
  if (bufA.length !== bufB.length) {
    // Still perform a comparison so the timing does not leak the length.
    timingSafeEqual(bufA, bufA)
    return false
  }
  return timingSafeEqual(bufA, bufB)
}