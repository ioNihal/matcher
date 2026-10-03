'use client'

import { useState } from 'react'
import { apiFetch, jsonBody } from '@/lib/client-api'
import { OtpInput } from './CodeInputs'
import { DigitInput } from './DigitInput'

/**
 * Two-step phone verification: request a code, then redeem it.
 *
 * The proof of verification is left in an httpOnly cookie set by the server, so this
 * component never holds a credential and `onVerified` simply means "the server now
 * believes this number is yours".
 */
export function PhoneVerification({
  purpose,
  initialPhone = '',
  onVerified,
  submitLabel,
  busyLabel,
}: {
  purpose: 'REGISTER' | 'RESET_PIN'
  initialPhone?: string
  /**
   * Called once the server has accepted the code. Receives the number that was
   * actually verified, so the caller never has to trust its own input field — the
   * one it holds could have been edited between requesting and verifying.
   */
  onVerified: (phone: string) => void | Promise<void>
  submitLabel: string
  busyLabel: string
}) {
  const [stage, setStage] = useState<'phone' | 'code'>('phone')
  const [phone, setPhone] = useState(initialPhone)
  const [masked, setMasked] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  async function requestCode(target: string) {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const result = await apiFetch<{ phoneMasked: string; expiresInSeconds: number }>(
        '/api/auth/otp/request',
        { method: 'POST', ...jsonBody({ phone: target, purpose }) },
      )
      setPhone(target)
      setMasked(result.phoneMasked)
      setCode('')
      setStage('code')
      const minutes = Math.round(result.expiresInSeconds / 60)
      setNotice(`We sent a 6-digit code to ${result.phoneMasked}. It expires in ${minutes} minutes.`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not send a code.')
    } finally {
      setBusy(false)
    }
  }

  async function verify() {
    setBusy(true)
    setError(null)
    try {
      await apiFetch('/api/auth/otp/verify', {
        method: 'POST',
        ...jsonBody({ phone, purpose, code }),
      })
      // Pass the verified number back rather than letting the caller reuse its own
      // input value, which may not be what the code was actually sent to.
      await onVerified(phone)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'That code did not work.')
      // Clear the entry so a retry starts from a clean field.
      setCode('')
    } finally {
      setBusy(false)
    }
  }

  if (stage === 'phone') {
    return (
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault()
          void requestCode(phone)
        }}
      >
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-mist">Mobile number</span>
          <DigitInput
            value={phone}
            onValueChange={setPhone}
            placeholder="98765 43210"
            autoComplete="tel-national"
            aria-invalid={Boolean(error)}
          />
        </label>

        {error ? <FormError message={error} /> : null}

        <Submit busy={busy} disabled={phone.replace(/\D/g, '').length < 10}>
          {busy ? 'Sending…' : 'Send code'}
        </Submit>

        <p className="text-center text-xs text-mist/80">
          We text a code to confirm the number is yours. Standard message rates apply.
        </p>
      </form>
    )
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault()
        void verify()
      }}
    >
      <div>
        <p className="text-sm text-mist">Enter the code sent to {masked}</p>
      </div>

      <OtpInput value={code} onValueChange={setCode} disabled={busy} />

      {error ? <FormError message={error} /> : null}
      {notice && !error ? <p className="text-center text-xs text-lime-300">{notice}</p> : null}

      <Submit busy={busy} disabled={code.length !== 6}>
        {busy ? busyLabel : submitLabel}
      </Submit>

      <div className="flex items-center justify-between text-sm">
        <button
          type="button"
          className="text-mist underline underline-offset-4 hover:text-cream"
          onClick={() => {
            setStage('phone')
            setCode('')
            setError(null)
            setNotice(null)
          }}
        >
          Change number
        </button>
        <button
          type="button"
          className="text-mist underline underline-offset-4 hover:text-cream disabled:opacity-50"
          disabled={busy}
          onClick={() => void requestCode(phone)}
        >
          Resend code
        </button>
      </div>
    </form>
  )
}

export function FormError({ message }: { message: string }) {
  return (
    <p
      role="alert"
      className="rounded-xl border border-blush-500/40 bg-blush-600/10 px-4 py-3 text-sm text-blush-400"
    >
      {message}
    </p>
  )
}

export function Submit({
  busy,
  disabled,
  children,
}: {
  busy?: boolean
  disabled?: boolean
  children: React.ReactNode
}) {
  return (
    <button
      type="submit"
      disabled={busy || disabled}
      aria-busy={busy}
      className={[
        'w-full rounded-xl px-5 py-3.5 text-base font-semibold transition',
        'disabled:cursor-not-allowed disabled:opacity-50',
        'bg-violet-500 text-cream hover:bg-violet-400 active:bg-violet-600',
      ].join(' ')}
    >
      {children}
    </button>
  )
}
