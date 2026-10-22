import { describe, expect, it } from 'vitest'
import { ApiError, assertCronSecret } from '@/lib/api'

const secret = 'cron-secret-used-by-the-test'

describe('cron authentication', () => {
  it('accepts Vercel Authorization Bearer secrets', () => {
    const request = new Request('https://example.test/api/cron/maintenance', {
      headers: { authorization: `Bearer ${secret}` },
    })

    expect(() => assertCronSecret(request, secret)).not.toThrow()
  })

  it('accepts the explicit secret header for manual callers', () => {
    const request = new Request('https://example.test/api/cron/maintenance', {
      headers: { 'x-cron-secret': secret },
    })

    expect(() => assertCronSecret(request, secret)).not.toThrow()
  })

  it('rejects invalid authorization instead of falling back to another header', () => {
    const request = new Request('https://example.test/api/cron/maintenance', {
      headers: {
        authorization: 'Basic invalid',
        'x-cron-secret': secret,
      },
    })

    expect(() => assertCronSecret(request, secret)).toThrow(ApiError)
  })
})