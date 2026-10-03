/**
 * Indian mobile number normalisation.
 *
 * Identity in FindMyCrush is the phone number, so this module is the single
 * place where "what is a valid number" is decided. Every comparison in the
 * matching engine relies on two numbers being byte-identical E.164 strings,
 * which is why normalisation is done on write and never on read.
 */

const INDIA_COUNTRY_CODE = '91'
const NATIONAL_NUMBER_LENGTH = 10

/** Current Indian mobile number allocations begin with 6, 7, 8 or 9. */
const FIRST_DIGIT_PATTERN = /^[6-9]$/

export class InvalidPhoneError extends Error {
  constructor(message = 'Enter a valid 10-digit Indian mobile number') {
    super(message)
    this.name = 'InvalidPhoneError'
  }
}

function digitsOnly(input: string): string {
  return input.replace(/\D/g, '')
}

/**
 * Accepts the shapes an Indian user is realistically going to type and returns
 * the canonical `+91XXXXXXXXXX` form.
 *
 * Accepted: 9876543210 · 09876543210 · 919876543210 · +91 98765 43210 ·
 *           0091-98765-43210 · +91 (98765) 43210
 *
 * Throws `InvalidPhoneError` for landlines, other countries, short codes and
 * anything that is not exactly 10 national digits starting 6-9.
 */
export function normalizeIndianPhone(input: string): string {
  if (typeof input !== 'string') throw new InvalidPhoneError()

  const trimmed = input.trim()

  // A `+` is only meaningful as the very first character. Anything else is
  // malformed rather than merely unusual, and silently repairing malformed input
  // is the wrong behaviour when the value is a user's identity.
  if (trimmed.includes('+') && !trimmed.startsWith('+')) throw new InvalidPhoneError()
  if ((trimmed.match(/\+/g) ?? []).length > 1) throw new InvalidPhoneError()

  // Keep digits only; separators and the + sign are cosmetic.
  let digits = digitsOnly(trimmed)

  if (digits.length === 0) throw new InvalidPhoneError()

  // International access code, e.g. 0091 98765 43210.
  if (digits.startsWith('00')) digits = digits.slice(2)

  // Country code with or without the + sign: 919876543210 / 919876543210.
  if (digits.length === NATIONAL_NUMBER_LENGTH + 2 && digits.startsWith(INDIA_COUNTRY_CODE)) {
    digits = digits.slice(2)
  }

  // National trunk prefix: 09876543210.
  if (digits.length === NATIONAL_NUMBER_LENGTH + 1 && digits.startsWith('0')) {
    digits = digits.slice(1)
  }

  if (digits.length !== NATIONAL_NUMBER_LENGTH) throw new InvalidPhoneError()
  if (!FIRST_DIGIT_PATTERN.test(digits[0]!)) throw new InvalidPhoneError()

  return `+${INDIA_COUNTRY_CODE}${digits}`
}

export function isValidIndianPhone(input: string): boolean {
  try {
    normalizeIndianPhone(input)
    return true
  } catch {
    return false
  }
}

/** Formats a canonical number for display: +91 98765 43210. */
export function formatPhoneForDisplay(e164: string): string {
  const national = e164.replace(/^\+91/, '')
  if (national.length !== NATIONAL_NUMBER_LENGTH) return e164
  return `+91 ${national.slice(0, 5)} ${national.slice(5)}`
}

/**
 * Masked form for administrative display. Deliberately reveals only the last
 * two digits — enough for an operator to correlate with a support ticket,
 * not enough to reconstruct a number.
 */
export function maskPhone(e164: string): string {
  const national = e164.replace(/^\+91/, '')
  if (national.length !== NATIONAL_NUMBER_LENGTH) return '+91 ••••••••••'
  return `+91 ••••• ${national.slice(-2)}`
}

/** Last two digits, stored on the user row for admin display. */
export function phoneLastTwo(e164: string): string {
  return e164.slice(-2)
}

/**
 * Scrubs every phone number out of free text before it reaches a log sink.
 *
 * Applied by the logger itself, so no call site can accidentally leak a number
 * through an error message, a SQL string, or a stack trace.
 */
export function redactPhones(text: string): string {
  if (!text) return text
  return text
    // +919876543210 and 919876543210
    .replace(/\+?91\d{10}\b/g, '+91••••••••••')
    // Bare 10-digit runs starting 6-9, optionally separated by one space or dash.
    .replace(/(^|[^\d])([6-9]\d{4})([\s-]?)(\d{5})\b/g, '$1$2$3•••••')
}