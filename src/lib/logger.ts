import 'server-only'
import { redactPhones } from './phone'
import { isProduction } from './env'

type Level = 'debug' | 'info' | 'warn' | 'error'

const LEVEL_ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 }

const minLevel: Level = isProduction ? 'info' : 'debug'

/**
 * Redacts phone numbers from arbitrary values before logging.
 *
 * Applied centrally so no call site can leak a number through an error message,
 * a SQL fragment, or a stack trace. Objects are walked recursively; anything
 * that is not a string, number, boolean or null is dropped rather than
 * stringified, because `JSON.stringify` on a Prisma error can pull in full row
 * contents.
 */
function scrub(value: unknown, depth = 0): unknown {
  if (depth > 4) return '[depth-limit]'

  if (value === null || value === undefined) return value

  if (typeof value === 'string') return redactPhones(value)
  if (typeof value === 'number' || typeof value === 'boolean') return value
  if (typeof value === 'bigint') return value.toString()

  if (value instanceof Date) return value.toISOString()
  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactPhones(value.message),
      stack: value.stack ? redactPhones(value.stack) : undefined,
    }
  }

  if (Array.isArray(value)) return value.slice(0, 20).map((item) => scrub(item, depth + 1))

  if (typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      // Never log credentials, even by accident.
      if (/pin|secret|password|token|codehash|authorization/i.test(key)) {
        out[key] = '[redacted]'
        continue
      }
      out[key] = scrub(item, depth + 1)
    }
    return out
  }

  return '[unloggable]'
}

function emit(level: Level, message: string, context?: Record<string, unknown>): void {
  if (LEVEL_ORDER[level] < LEVEL_ORDER[minLevel]) return

  const payload = {
    level,
    time: new Date().toISOString(),
    message: redactPhones(message),
    ...(context ? (scrub(context) as Record<string, unknown>) : {}),
  }

  const line = JSON.stringify(payload)

  if (level === 'error') console.error(line)
  else if (level === 'warn') console.warn(line)
  else console.log(line)
}

export const logger = {
  debug: (message: string, context?: Record<string, unknown>) => emit('debug', message, context),
  info: (message: string, context?: Record<string, unknown>) => emit('info', message, context),
  warn: (message: string, context?: Record<string, unknown>) => emit('warn', message, context),
  error: (message: string, context?: Record<string, unknown>) => emit('error', message, context),
}