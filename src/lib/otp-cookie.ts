import 'server-only'
import { cookies } from 'next/headers'
import type { VerificationPurpose } from './otp'

/**
 * Carries proof of a redeemed OTP from the verify step to the register/reset
 * step.
 *
 * Held in an httpOnly cookie rather than returned to the page. The token is a
 * bearer credential for exactly one action, so keeping it out of client-side
 * JavaScript means a cross-site scripting bug cannot read it out of `document.cookie`
 * and replay it. The service layer still validates the token independently, so
 * forging the cookie is not sufficient on its own.
 *
 * One cookie name per purpose, so a number verified for registration can never be
 * presented as verification for a PIN reset even if the token binding were removed.
 */
const COOKIE_NAMES: Record<VerificationPurpose, string> = {
  REGISTER: 'fmc_otp_register',
  RESET_PIN: 'fmc_otp_reset',
}

const TTL_SECONDS = 15 * 60

export async function setOtpVerificationCookie(
  token: string,
  purpose: VerificationPurpose,
): Promise<void> {
  const cookieStore = await cookies()
  cookieStore.set(COOKIE_NAMES[purpose], token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: TTL_SECONDS,
  })
}

export async function clearOtpVerificationCookie(purpose: VerificationPurpose): Promise<void> {
  const cookieStore = await cookies()
  cookieStore.set(COOKIE_NAMES[purpose], '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  })
}

export async function readOtpVerificationCookie(
  purpose: VerificationPurpose,
): Promise<string | null> {
  const cookieStore = await cookies()
  return cookieStore.get(COOKIE_NAMES[purpose])?.value ?? null
}
