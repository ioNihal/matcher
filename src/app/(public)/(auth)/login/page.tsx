'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { DigitInput } from '@/components/DigitInput'
import { PinInput } from '@/components/CodeInputs'
import { FormError, Submit } from '@/components/PhoneVerification'
import { apiFetch, jsonBody, ApiRequestError } from '@/lib/client-api'

/**
 * Where we are willing to send someone after they sign in.
 *
 * `proxy.ts` puts the originally requested page in `?next=`, but that value came from a
 * URL, so it is attacker-controllable and cannot be passed to `router.replace()`
 * unchecked — `?next=https://evil.example` would turn a successful sign-in into a
 * convincing redirect off-site. Rather than reason about path syntax, the allowlist is
 * exhaustive: these are the only member pages that exist.
 */
const POST_SIGN_IN_PATHS = ['/dashboard', '/settings'] as const

export default function LoginPage() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [phone, setPhone] = useState('')
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [lockedUntil, setLockedUntil] = useState<string | null>(null)

  const next = searchParams.get('next')
  const destination =
    next && (POST_SIGN_IN_PATHS as readonly string[]).includes(next) ? next : '/dashboard'

  async function signIn(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    setLockedUntil(null)

    try {
      await apiFetch('/api/auth/login', { method: 'POST', ...jsonBody({ phone, pin }) })
      router.replace(destination)
      router.refresh()
    } catch (cause) {
      if (cause instanceof ApiRequestError && cause.code === 'ACCOUNT_LOCKED') {
        setLockedUntil('Too many wrong attempts. Try again in a little while.')
      }
      setError(cause instanceof Error ? cause.message : 'Could not sign you in.')
      setPin('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="shell flex flex-1 flex-col justify-center py-10">
      <h1 className="text-4xl">Welcome back</h1>

      <form className="card mt-8 space-y-5 p-6" onSubmit={signIn}>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-mist">Mobile number</span>
          <DigitInput
            value={phone}
            onValueChange={setPhone}
            disabled={busy}
            autoComplete="tel-national"
            placeholder="98765 43210"
            aria-invalid={Boolean(error)}
          />
        </label>

        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-mist">Your PIN</span>
          <PinInput value={pin} onValueChange={setPin} disabled={busy} autoFocus />
        </label>

        {error ? <FormError message={error} /> : null}
        {lockedUntil ? (
          <p role="status" className="text-center text-sm text-blush-400">
            {lockedUntil}
          </p>
        ) : null}

        <Submit busy={busy} disabled={pin.length !== 4 || phone.replace(/\D/g, '').length < 10}>
          {busy ? 'Signing in…' : 'Sign in'}
        </Submit>

        <Link
          href="/forgot-pin"
          className="block text-center text-sm text-mist underline underline-offset-4 hover:text-cream"
        >
          I forgot my PIN
        </Link>
      </form>

      <p className="mt-6 text-center text-sm text-mist">
        New here?{' '}
        <Link href="/register" className="text-cream underline underline-offset-4">
          Create an account
        </Link>
      </p>
    </main>
  )
}
