'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Heart } from 'lucide-react'
import { PhoneVerification, FormError, Submit } from '@/components/PhoneVerification'
import { PinInput } from '@/components/CodeInputs'
import { apiFetch, jsonBody } from '@/lib/client-api'

type Stage = 'phone' | 'pin'

/**
 * Registration.
 *
 * Three steps in one screen: verify the number, choose a PIN, accept the terms.
 *
 * The age checkbox is deliberately required here and not only behind the landing
 * page overlay, so the durable `ageVerifiedAt` record on the user row can only
 * exist if someone actually ticked it.
 */
export default function RegisterPage() {
  const router = useRouter()
  const [stage, setStage] = useState<Stage>('phone')
  const [phone, setPhone] = useState('')
  const [pin, setPin] = useState('')
  const [confirmPin, setConfirmPin] = useState('')
  const [ageConfirmed, setAgeConfirmed] = useState(false)
  const [termsAccepted, setTermsAccepted] = useState(false)
  const [privacyAccepted, setPrivacyAccepted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function finishRegistration() {
    if (pin !== confirmPin) {
      setError('Those two PINs do not match.')
      return
    }

    setBusy(true)
    setError(null)
    try {
      await apiFetch('/api/auth/register', {
        method: 'POST',
        ...jsonBody({ phone, pin, ageConfirmed, termsAccepted, privacyAccepted }),
      })
      // The session cookie is set by the response, so a hard navigation is safe.
      router.replace('/dashboard')
      router.refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not create your account.')
      // A rejected verification sends the user back to re-verify the number.
      if (cause instanceof Error && cause.message.toLowerCase().includes('verify')) {
        setStage('phone')
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="shell flex min-h-dvh flex-col justify-center py-10">
      <Link href="/" className="mb-8 flex items-center gap-2 font-display text-lg">
        <Heart className="size-5 fill-blush-500 text-blush-500" aria-hidden="true" />
        Find My Crush
      </Link>

      <h1 className="text-4xl">Create your account</h1>
      <p className="mt-2 text-sm text-mist">
        Your number is your identity. There is no name, photo or profile attached to it.
      </p>

      <div className="card mt-8 p-6">
        {stage === 'phone' ? (
          <PhoneVerification
            purpose="REGISTER"
            onVerified={(verifiedPhone) => {
              // Use the number the server actually verified, not whatever is still
              // sitting in the input field.
              setPhone(verifiedPhone)
              setStage('pin')
            }}
            submitLabel="Continue"
            busyLabel="Verifying…"
          />
        ) : (
          <form
            className="space-y-5"
            onSubmit={(event) => {
              event.preventDefault()
              void finishRegistration()
            }}
          >
            <p className="text-sm text-mist">
              Number verified. Now pick a PIN you will remember — four digits, and the only
              thing protecting your account.
            </p>

            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-mist">New PIN</span>
              <PinInput value={pin} onValueChange={setPin} autoFocus disabled={busy} />
            </label>

            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-mist">Confirm PIN</span>
              <PinInput
                value={confirmPin}
                onValueChange={setConfirmPin}
                disabled={busy}
                label="Confirm 4-digit PIN"
              />
            </label>

            <fieldset className="space-y-3 border-t border-violet-400/10 pt-5">
              <legend className="sr-only">Confirmations</legend>

              <Check
                checked={ageConfirmed}
                onChange={setAgeConfirmed}
                disabled={busy}
                label="I confirm I am 18 or older."
              />
              <Check
                checked={termsAccepted}
                onChange={setTermsAccepted}
                disabled={busy}
                label={
                  <>
                    I accept the{' '}
                    <Link href="/terms" className="text-cream underline underline-offset-4">
                      Terms
                    </Link>
                    .
                  </>
                }
              />
              <Check
                checked={privacyAccepted}
                onChange={setPrivacyAccepted}
                disabled={busy}
                label={
                  <>
                    I accept the{' '}
                    <Link href="/privacy" className="text-cream underline underline-offset-4">
                      Privacy Policy
                    </Link>
                    .
                  </>
                }
              />
            </fieldset>

            {error ? <FormError message={error} /> : null}

            <Submit
              busy={busy}
              disabled={!ageConfirmed || !termsAccepted || !privacyAccepted || pin.length !== 4}
            >
              {busy ? 'Creating…' : 'Create account'}
            </Submit>

            <button
              type="button"
              className="w-full text-center text-sm text-mist underline underline-offset-4 hover:text-cream"
              onClick={() => setStage('phone')}
            >
              Use a different number
            </button>
          </form>
        )}
      </div>

      <p className="mt-6 text-center text-sm text-mist">
        Already registered?{' '}
        <Link href="/login" className="text-cream underline underline-offset-4">
          Sign in
        </Link>
      </p>
    </main>
  )
}

function Check({
  checked,
  onChange,
  disabled,
  label,
}: {
  checked: boolean
  onChange: (value: boolean) => void
  disabled?: boolean
  label: React.ReactNode
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3 text-sm leading-relaxed text-mist">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 size-5 shrink-0 accent-violet-500"
      />
      <span>{label}</span>
    </label>
  )
}
