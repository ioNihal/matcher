'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Heart } from 'lucide-react'
import { PhoneVerification, FormError, Submit } from '@/components/PhoneVerification'
import { PinInput } from '@/components/CodeInputs'
import { apiFetch, jsonBody } from '@/lib/client-api'

/**
 * Forgotten-PIN recovery.
 *
 * Follows the same shape as registration — verify the number, then set a new PIN —
 * so the recovery path cannot drift into being a weaker version of the sign-up
 * path. It is deliberately the *only* way to take over an account, which is why
 * every step is gated on proving control of the phone number.
 */
export default function ForgotPinPage() {
  const router = useRouter()
  const [stage, setStage] = useState<'phone' | 'pin'>('phone')
  const [phone, setPhone] = useState('')
  const [newPin, setNewPin] = useState('')
  const [confirmPin, setConfirmPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submitPin(event: React.FormEvent) {
    event.preventDefault()
    if (newPin !== confirmPin) {
      setError('Those two PINs do not match.')
      return
    }

    setBusy(true)
    setError(null)
    try {
      await apiFetch('/api/auth/pin-reset', {
        method: 'POST',
        ...jsonBody({ phone, newPin }),
      })
      // Every session was revoked server-side, so sign in again with the new PIN.
      router.replace('/login')
      router.refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not reset your PIN.')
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

      <h1 className="text-4xl">Reset your PIN</h1>
      <p className="mt-2 text-sm text-mist">
        We will text a code to your number. If it reaches you, you can set a new PIN.
      </p>

      <div className="card mt-8 p-6">
        {stage === 'phone' ? (
          <PhoneVerification
            purpose="RESET_PIN"
            onVerified={(verifiedPhone) => {
              setPhone(verifiedPhone)
              setStage('pin')
            }}
            submitLabel="Continue"
            busyLabel="Verifying…"
          />
        ) : (
          <form className="space-y-5" onSubmit={submitPin}>
            <p className="text-sm text-mist">Choose a new four-digit PIN.</p>

            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-mist">New PIN</span>
              <PinInput value={newPin} onValueChange={setNewPin} autoFocus disabled={busy} />
            </label>

            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-mist">Confirm new PIN</span>
              <PinInput
                value={confirmPin}
                onValueChange={setConfirmPin}
                disabled={busy}
                label="Confirm new 4-digit PIN"
              />
            </label>

            {error ? <FormError message={error} /> : null}

            <Submit busy={busy} disabled={newPin.length !== 4}>
              {busy ? 'Saving…' : 'Set new PIN'}
            </Submit>

            <p className="text-center text-xs text-mist/80">
              Setting a new PIN signs you out everywhere, including this device.
            </p>
          </form>
        )}
      </div>

      <p className="mt-6 text-center text-sm text-mist">
        <Link href="/login" className="text-cream underline underline-offset-4">
          Back to sign in
        </Link>
      </p>
    </main>
  )
}
