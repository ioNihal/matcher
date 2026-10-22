'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { FormError, Submit } from '@/components/PhoneVerification'
import { apiFetch, jsonBody } from '@/lib/client-api'

export function AdminLoginForm() {
  const router = useRouter()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function signIn(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await apiFetch('/api/admin/auth/login', {
        method: 'POST',
        ...jsonBody({ email, password }),
      })
      router.replace('/admin')
      router.refresh()
    } catch (cause) {
      setPassword('')
      setError(cause instanceof Error ? cause.message : 'Could not sign you in.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="card mt-7 max-w-md space-y-5 p-6" onSubmit={signIn}>
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium text-mist">Email</span>
        <input
          type="email"
          autoComplete="username"
          required
          maxLength={254}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          disabled={busy}
          className="field"
        />
      </label>
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium text-mist">Password</span>
        <input
          type="password"
          autoComplete="current-password"
          required
          minLength={12}
          maxLength={128}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          disabled={busy}
          className="field"
        />
      </label>
      {error ? <FormError message={error} /> : null}
      <Submit busy={busy} disabled={!email.includes('@') || password.length < 12}>
        {busy ? 'Signing in…' : 'Sign in to admin'}
      </Submit>
    </form>
  )
}