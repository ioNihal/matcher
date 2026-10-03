import { z } from 'zod'

/**
 * Request schemas shared by route handlers.
 *
 * Kept in one place so the same field cannot be validated one way in the route and
 * a different way in the service. Messages are user-facing copy, so they are
 * written to be shown directly in a form.
 */

/**
 * Deliberately permissive: the authoritative validation lives in
 * `normalizeIndianPhone`, which accepts every shape an Indian user realistically
 * types. Rejecting unusual-but-valid input here with a regex would duplicate that
 * logic and drift from it.
 */
export const phoneSchema = z
  .string()
  .trim()
  .min(1, 'Enter your mobile number')
  .max(32, 'That mobile number is too long')

export const pinSchema = z
  .string()
  .trim()
  .regex(/^\d{4}$/, 'Your PIN must be exactly 4 digits')

export const otpCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'Enter the 6-digit code')

export const otpPurposeSchema = z.enum(['REGISTER', 'RESET_PIN'])

export const requestOtpSchema = z.object({
  phone: phoneSchema,
  purpose: otpPurposeSchema,
})

export const verifyOtpSchema = z.object({
  phone: phoneSchema,
  purpose: otpPurposeSchema,
  code: otpCodeSchema,
})

export const registerSchema = z.object({
  phone: phoneSchema,
  pin: pinSchema,
  ageConfirmed: z.literal(true, { message: 'You must confirm you are 18 or older' }),
  termsAccepted: z.literal(true, { message: 'You must accept the Terms' }),
  privacyAccepted: z.literal(true, { message: 'You must accept the Privacy Policy' }),
})

export const loginSchema = z.object({
  phone: phoneSchema,
  pin: pinSchema,
})

export const resetPinSchema = z.object({
  phone: phoneSchema,
  newPin: pinSchema,
})

export const submitCrushSchema = z.object({
  // Sent in the POST body only. Never a query parameter, because query strings
  // land in access logs, browser history and any analytics the CDN collects.
  targetPhone: phoneSchema,
  slotIndex: z.coerce
    .number()
    .int('Choose a valid slot')
    .min(1, 'Choose a valid slot')
    .max(10, 'Choose a valid slot'),
})

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).catch(1).default(1),
  perPage: z.coerce.number().int().min(1).max(100).catch(50).default(50),
})

export const adminUserFilterSchema = z.object({
  status: z.enum(['ACTIVE', 'BLOCKED', 'DELETED']).catch('ACTIVE').default('ACTIVE'),
  query: z.string().trim().max(64).catch('').default(''),
})
