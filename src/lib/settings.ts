import 'server-only'
import { db } from './db'
import { logger } from './logger'

/**
 * Admin-configurable system settings.
 *
 * Values live in `app_settings` as JSONB so new knobs can be introduced without
 * a migration. Reads are cached briefly to keep the settings table off the hot
 * path of every slot submission; admin writes invalidate the cache immediately.
 */
export const SETTING_KEYS = [
  'cooldownDays',
  'maxSlots',
  'sessionTtlDays',
  'sessionMaxPerUser',
  'otpTtlSeconds',
  'otpMaxVerifyAttempts',
  'otpMaxSendsPerHourPerPhone',
  'otpMaxSendsPerHourPerIp',
  'otpMaxSendsPerDayPerIp',
  'loginMaxFailedAttempts',
  'loginLockMinutes',
  'crushMaxPerDayPerUser',
  'crushMaxPerDayPerIp',
  'smsEnabled',
] as const

export type SettingKey = (typeof SETTING_KEYS)[number]

/** The only setting stored as a boolean; everything else is numeric. */
export type BooleanSettingKey = 'smsEnabled'
export type NumericSettingKey = Exclude<SettingKey, BooleanSettingKey>

export type NumericSettings = Record<NumericSettingKey, number>
export type AppSettings = NumericSettings & Record<BooleanSettingKey, boolean>

export const SETTING_DEFAULTS: AppSettings = {
  cooldownDays: 30,
  maxSlots: 3,
  sessionTtlDays: 30,
  sessionMaxPerUser: 5,
  otpTtlSeconds: 300,
  otpMaxVerifyAttempts: 5,
  otpMaxSendsPerHourPerPhone: 3,
  otpMaxSendsPerHourPerIp: 10,
  otpMaxSendsPerDayPerIp: 20,
  loginMaxFailedAttempts: 5,
  loginLockMinutes: 30,
  crushMaxPerDayPerUser: 3,
  crushMaxPerDayPerIp: 10,
  smsEnabled: true,
}

/** Bounds enforced on every admin write, so a bad PATCH cannot brick the site. */
export const SETTING_BOUNDS: Record<SettingKey, { min: number; max: number }> = {
  cooldownDays: { min: 0, max: 365 },
  maxSlots: { min: 1, max: 10 },
  sessionTtlDays: { min: 1, max: 365 },
  sessionMaxPerUser: { min: 1, max: 20 },
  otpTtlSeconds: { min: 60, max: 900 },
  otpMaxVerifyAttempts: { min: 1, max: 10 },
  otpMaxSendsPerHourPerPhone: { min: 1, max: 20 },
  otpMaxSendsPerHourPerIp: { min: 1, max: 100 },
  otpMaxSendsPerDayPerIp: { min: 1, max: 500 },
  loginMaxFailedAttempts: { min: 3, max: 10 },
  loginLockMinutes: { min: 1, max: 1440 },
  crushMaxPerDayPerUser: { min: 1, max: 20 },
  crushMaxPerDayPerIp: { min: 1, max: 100 },
  smsEnabled: { min: 0, max: 1 },
}

const CACHE_TTL_MS = 30_000

let cache: { value: AppSettings; expiresAt: number } | null = null

export function invalidateSettingsCache(): void {
  cache = null
}

export async function getSettings(): Promise<AppSettings> {
  const now = Date.now()
  if (cache && cache.expiresAt > now) return cache.value

  const rows = await db.appSetting.findMany()

  const merged: AppSettings = { ...SETTING_DEFAULTS }
  for (const row of rows) {
    if (!(row.key in SETTING_DEFAULTS)) continue
    const key = row.key as SettingKey
    const raw: unknown = row.value

    if (key === 'smsEnabled') {
      merged.smsEnabled = typeof raw === 'boolean' ? raw : raw === 'true' || raw === 1
      continue
    }

    const value = typeof raw === 'number' ? raw : Number(raw)
    if (Number.isFinite(value)) {
      merged[key] = value
    } else {
      logger.warn('Ignoring non-numeric setting value, keeping the default', { key, raw })
    }
  }

  cache = { value: merged, expiresAt: now + CACHE_TTL_MS }
  return merged
}

export async function getNumericSetting(key: NumericSettingKey): Promise<number> {
  return (await getSettings())[key]
}

export async function getBooleanSetting(key: BooleanSettingKey): Promise<boolean> {
  return (await getSettings())[key]
}

export async function updateSetting(
  key: SettingKey,
  value: number | boolean,
  actorId: string | null,
): Promise<AppSettings> {
  if (!(key in SETTING_DEFAULTS)) throw new Error(`Unknown setting: ${key}`)

  if (key === 'smsEnabled') {
    const coerced = typeof value === 'boolean' ? value : Number(value) === 1
    await db.appSetting.upsert({
      where: { key },
      create: { key, value: coerced as never, updatedBy: actorId },
      update: { value: coerced as never, updatedBy: actorId },
    })
    invalidateSettingsCache()
    logger.info('Setting updated', { key, value: coerced, actorId })
    return getSettings()
  }

  const n = Number(value)
  if (!Number.isFinite(n)) throw new Error(`${key} must be a number`)

  const bounds = SETTING_BOUNDS[key as NumericSettingKey]
  if (n < bounds.min || n > bounds.max) {
    throw new Error(`${key} must be between ${bounds.min} and ${bounds.max}`)
  }
  const truncated = Math.trunc(n)

  await db.appSetting.upsert({
    where: { key },
    create: { key, value: truncated as never, updatedBy: actorId },
    update: { value: truncated as never, updatedBy: actorId },
  })

  invalidateSettingsCache()
  logger.info('Setting updated', { key, value, actorId })
  return getSettings()
}

/** Idempotently writes any missing defaults. Safe to run on every deploy. */
export async function seedDefaultSettings(actorId: string | null = null): Promise<void> {
  for (const [key, value] of Object.entries(SETTING_DEFAULTS)) {
    await db.appSetting.upsert({
      where: { key },
      create: { key: key as SettingKey, value: value as never, updatedBy: actorId },
      update: {},
    })
  }
  invalidateSettingsCache()
}