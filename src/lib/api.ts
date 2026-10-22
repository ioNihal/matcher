import 'server-only'
import { NextResponse } from 'next/server'
import { ZodError, type ZodType } from 'zod'
import { InvalidPhoneError } from './phone'
import { RateLimitExceededError } from './rate-limit'
import { OriginNotAllowedError } from './request'
import { safeEqualHex } from './crypto'
import { OtpError } from './otp'
import { SubmitCrushError } from './matching'
import { NotAuthenticatedError, AccountLockedError } from './session'
import { logger } from './logger'

export interface ApiErrorBody {
  error: {
    code: string
    message: string
    /** Field-level validation issues, safe to show to the user. */
    fields?: Record<string, string>
  }
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields?: Record<string, string>,
    /** Sent back as a `Retry-After` header, when the client should back off. */
    readonly retryAfterSeconds?: number,
  ) {
    super(message)
    this.name = 'ApiError'
  }

  static badRequest(message: string, code = 'BAD_REQUEST'): ApiError {
    return new ApiError(400, code, message)
  }
  static unauthorized(message = 'Please sign in to continue'): ApiError {
    return new ApiError(401, 'UNAUTHENTICATED', message)
  }
  static forbidden(message = 'Not allowed'): ApiError {
    return new ApiError(403, 'FORBIDDEN', message)
  }
  static notFound(message = 'Not found'): ApiError {
    return new ApiError(404, 'NOT_FOUND', message)
  }
  static conflict(message: string, code = 'CONFLICT'): ApiError {
    return new ApiError(409, code, message)
  }
  static tooManyRequests(message: string, retryAfterSeconds: number): ApiError {
    return new ApiError(429, 'RATE_LIMITED', message, undefined, retryAfterSeconds)
  }
}

export function jsonOk<T>(data: T, init?: ResponseInit): NextResponse {
  return NextResponse.json(data as object, init)
}

export function jsonError(status: number, code: string, message: string, fields?: Record<string, string>) {
  const body: ApiErrorBody = { error: { code, message, ...(fields ? { fields } : {}) } }
  return NextResponse.json(body, { status })
}

/**
 * Wraps a route handler so every failure path produces the same JSON envelope
 * and never leaks an internal message, a stack trace, or a database error to the
 * client. Unexpected errors are logged server-side and reported as a generic
 * 500.
 */
export function route<Args extends unknown[]>(
  handler: (...args: Args) => Promise<NextResponse>,
): (...args: Args) => Promise<NextResponse> {
  return async (...args: Args) => {
    try {
      return await handler(...args)
    } catch (error) {
      return toErrorResponse(error)
    }
  }
}

export function toErrorResponse(error: unknown): NextResponse {
  if (error instanceof ApiError) {
    const headers: Record<string, string> = {}
    if (error.retryAfterSeconds !== undefined) {
      headers['Retry-After'] = String(error.retryAfterSeconds)
    }
    const body: ApiErrorBody = {
      error: { code: error.code, message: error.message, ...(error.fields ? { fields: error.fields } : {}) },
    }
    return NextResponse.json(body, { status: error.status, headers })
  }

  if (error instanceof ZodError) {
    const fields: Record<string, string> = {}
    for (const issue of error.issues) {
      const key = issue.path.join('.') || '_'
      if (!fields[key]) fields[key] = issue.message
    }
    const first = Object.values(fields)[0] ?? 'Invalid request'
    return jsonError(422, 'VALIDATION_FAILED', first, fields)
  }

  if (error instanceof InvalidPhoneError) {
    return jsonError(422, 'INVALID_PHONE', error.message)
  }

  if (error instanceof RateLimitExceededError) {
    return NextResponse.json(
      { error: { code: 'RATE_LIMITED', message: error.message } } satisfies ApiErrorBody,
      { status: 429, headers: { 'Retry-After': String(error.retryAfterSeconds) } },
    )
  }

  if (error instanceof OtpError) {
    const status = error.code === 'DELIVERY_FAILED' ? 503 : 400
    return jsonError(status, error.code, error.message)
  }

  if (error instanceof SubmitCrushError) {
    const status = error.code === 'RATE_LIMITED' ? 429 : error.code === 'SLOT_INVALID' ? 422 : 409
    const headers: Record<string, string> = {}
    if (error.retryAt) {
      headers['Retry-After'] = String(
        Math.max(1, Math.ceil((error.retryAt.getTime() - Date.now()) / 1000)),
      )
    }
    return NextResponse.json(
      { error: { code: error.code, message: error.message } } satisfies ApiErrorBody,
      { status, headers },
    )
  }

  if (error instanceof NotAuthenticatedError) {
    return jsonError(401, 'UNAUTHENTICATED', error.message)
  }

  if (error instanceof AccountLockedError) {
    return NextResponse.json(
      {
        error: { code: 'ACCOUNT_LOCKED', message: error.message, lockedUntil: error.until.toISOString() },
      } satisfies ApiErrorBody & { error: { code: string; message: string; lockedUntil: string } },
      { status: 423 },
    )
  }

  if (error instanceof OriginNotAllowedError) {
    return jsonError(403, 'BAD_ORIGIN', 'Cross-origin request blocked')
  }

  logger.error('Unhandled route error', { error })
  return jsonError(500, 'INTERNAL_ERROR', 'Something went wrong. Please try again.')
}

/** Parses and validates a JSON request body. */
export async function parseJson<T>(request: Request, schema: ZodType<T>): Promise<T> {
  let raw: unknown
  try {
    raw = await request.json()
  } catch {
    throw ApiError.badRequest('Request body must be valid JSON')
  }
  return schema.parse(raw)
}

/**
 * Authenticates a scheduled-job request.
 *
 * Compared in constant time so the endpoint cannot be used to recover the secret
 * one character at a time through response timing.
 */
export function assertCronSecret(request: Request, expected: string): void {
  const authorization = request.headers.get('authorization')
  const provided = authorization
    ? authorization.startsWith('Bearer ')
      ? authorization.slice('Bearer '.length)
      : null
    : request.headers.get('x-cron-secret')
  if (!provided || !safeEqualHex(provided, expected)) {
    throw ApiError.forbidden('Invalid cron secret')
  }
}