import 'dotenv/config'
import { z } from 'zod'

const serverSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),

    // Pooled connection for runtime traffic. On Vercel this MUST point at a
    // pooler (PgBouncer / Supabase / Neon) or the database will refuse
    // connections once the plan connection limit is reached.
    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
    // Direct (unpooled) connection used only by `prisma migrate`.
    DIRECT_URL: z.string().min(1).optional(),
    // Dedicated database for the integration suite, which truncates tables.
    TEST_DATABASE_URL: z.string().min(1).optional(),

    SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 chars'),
    OTP_PEPPER: z.string().min(32, 'OTP_PEPPER must be at least 32 chars'),
    CRON_SECRET: z.string().min(16, 'CRON_SECRET must be at least 16 chars'),

    APP_URL: z.string().url('APP_URL must be an absolute URL'),

    SMS_PROVIDER: z.enum(['mock', 'msg91']).default('mock'),
    DEV_TOOLS: z.string().optional(),
    VERCEL_ENV: z.enum(['development', 'preview', 'production']).optional(),
    VERCEL_URL: z.string().optional(),
    PREVIEW_MOCK_SMS: z.string().optional(),
    PREVIEW_MOCK_SMS_KEY: z.string().optional(),
    PREVIEW_DEMO_PHONES: z.string().optional(),
    MSG91_AUTH_KEY: z.string().optional(),
    MSG91_AUTH_TEMPLATE_ID: z.string().optional(),
    MSG91_SMS_TEMPLATE_ID: z.string().optional(),
    MSG91_SENDER_ID: z.string().default('FMCMC'),

    /**
     * Bypasses the production invariant checks below.
     *
     * `next build` sets NODE_ENV=production even for a local build, so a machine
     * with mock SMS configured would otherwise be unable to verify that the app
     * compiles. This escape hatch exists purely for that, and MUST stay unset on
     * the deployment platform — setting it in a production environment would
     * permit shipping with mock SMS.
     */
    SKIP_ENV_VALIDATION: z.string().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.NODE_ENV !== 'production') return
    if (value.SKIP_ENV_VALIDATION === 'true') return

    const previewMockSms =
      value.VERCEL_ENV === 'preview' &&
      value.PREVIEW_MOCK_SMS === 'true' &&
      value.SMS_PROVIDER === 'mock'
    if (previewMockSms) {
      if (!value.PREVIEW_MOCK_SMS_KEY || value.PREVIEW_MOCK_SMS_KEY.length < 32) {
        ctx.addIssue({
          code: 'custom',
          path: ['PREVIEW_MOCK_SMS_KEY'],
          message: 'PREVIEW_MOCK_SMS_KEY must be at least 32 characters when Preview mock SMS is enabled.',
        })
      }
      const demoPhones = (value.PREVIEW_DEMO_PHONES ?? '')
        .split(',')
        .map((phone) => phone.trim())
        .filter(Boolean)
      if (
        demoPhones.length === 0 ||
        demoPhones.some((phone) => !/^\+91[6-9]\d{9}$/.test(phone))
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['PREVIEW_DEMO_PHONES'],
          message: 'Set a comma-separated allowlist of canonical fake Indian demo numbers for Preview mock SMS.',
        })
      }
      return
    }

    if (value.SMS_PROVIDER !== 'msg91') {
      ctx.addIssue({
        code: 'custom',
        path: ['SMS_PROVIDER'],
        message: 'SMS_PROVIDER must be "msg91" in production. Mock SMS is allowed only in an explicitly enabled Vercel Preview deployment.',
      })
    }
    if (!value.MSG91_AUTH_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['MSG91_AUTH_KEY'],
        message: 'MSG91_AUTH_KEY is required in production.',
      })
    }
    if (!value.MSG91_AUTH_TEMPLATE_ID) {
      ctx.addIssue({
        code: 'custom',
        path: ['MSG91_AUTH_TEMPLATE_ID'],
        message: 'MSG91_AUTH_TEMPLATE_ID is required in production.',
      })
    }
    if (!value.MSG91_SMS_TEMPLATE_ID) {
      ctx.addIssue({
        code: 'custom',
        path: ['MSG91_SMS_TEMPLATE_ID'],
        message: 'MSG91_SMS_TEMPLATE_ID is required in production.',
      })
    }
  })

const parsed = serverSchema.safeParse(process.env)

if (!parsed.success) {
  const detail = parsed.error.issues
    .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
    .join('\n')
  throw new Error(`Invalid environment configuration:\n${detail}`)
}

export const env = parsed.data

export const isProduction = env.NODE_ENV === 'production'
export const mockSmsEnabled =
  env.SMS_PROVIDER === 'mock' &&
  ((!isProduction && env.DEV_TOOLS === 'true') ||
    (isProduction && env.VERCEL_ENV === 'preview' && env.PREVIEW_MOCK_SMS === 'true'))

/** Mock verification codes are local-dev or explicitly opted-in Preview only. */
export const devToolsEnabled = mockSmsEnabled

export type Env = typeof env