'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Heart, Monitor, Trash2, LogOut } from 'lucide-react'
import { FormError } from '@/components/PhoneVerification'
import { apiFetch, ApiRequestError } from '@/lib/client-api'

interface MeResponse {
  phone: string
  phoneLast2: string
  isAdmin: boolean
  memberSince: string
  consents: { age: boolean; terms: boolean; privacy: boolean }
  sessions: Array<{
    id: string
    userAgent: string | null
    createdAt: string
    lastUsedAt: string
    expiresAt: string
    isCurrent: boolean
  }>
}

export default function SettingsPage() {
  const router = useRouter()
  const [me, setMe] = useState<MeResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [deletePhrase, setDeletePhrase] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      setMe(await apiFetch<MeResponse>('/api/me'))
    } catch (cause) {
      if (cause instanceof ApiRequestError && cause.status === 401) {
        router.replace('/login')
        return
      }
      setError(cause instanceof Error ? cause.message : 'Could not load your settings.')
    }
  }, [router])

  useEffect(() => {
    void load()
  }, [load])

  async function signOut() {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined)
    router.replace('/login')
    router.refresh()
  }

  async function deleteAccount() {
    setBusy(true)
    setError(null)
    try {
      await apiFetch('/api/me/account', { method: 'DELETE' })
      router.replace('/')
      router.refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not delete your account.')
      setBusy(false)
    }
  }

  return (
    <main className="shell min-h-dvh py-8">
      <Link href="/dashboard" className="mb-8 flex items-center gap-2 font-display text-lg">
        <Heart className="size-5 fill-blush-500 text-blush-500" aria-hidden="true" />
        Find My Crush
      </Link>

      <h1 className="text-4xl">Settings</h1>

      {error ? (
        <div className="mt-5">
          <FormError message={error} />
        </div>
      ) : null}

      {me ? (
        <div className="mt-8 space-y-4">
          <section className="card p-5">
            <h2 className="text-lg">Your account</h2>
            <dl className="mt-3 space-y-2 text-sm">
              <Row label="Number" value={me.phone} />
              <Row label="Member since" value={new Date(me.memberSince).toLocaleDateString('en-IN')} />
              <Row
                label="Consents"
                value={
                  [me.consents.age && '18+', me.consents.terms && 'Terms', me.consents.privacy && 'Privacy']
                    .filter(Boolean)
                    .join(' · ') || 'None recorded'
                }
              />
            </dl>
          </section>

          <section className="card p-5">
            <h2 className="flex items-center gap-2 text-lg">
              <Monitor className="size-4" aria-hidden="true" />
              Signed-in devices
            </h2>
            <ul className="mt-3 space-y-2.5">
              {me.sessions.map((session) => (
                <li key={session.id} className="flex items-center justify-between text-sm">
                  <span className="text-mist">
                    {session.userAgent ?? 'Unknown device'}
                    {session.isCurrent ? ' · this device' : ''}
                  </span>
                  <span className="text-xs text-mist/70">
                    last used {new Date(session.lastUsedAt).toLocaleDateString('en-IN')}
                  </span>
                </li>
              ))}
            </ul>
            <button
              onClick={() => void signOut()}
              className="mt-4 inline-flex items-center gap-2 rounded-xl border border-violet-400/25 px-4 py-2.5 text-sm font-semibold hover:text-cream"
            >
              <LogOut className="size-4" aria-hidden="true" />
              Sign out of this device
            </button>
          </section>

          <section className="card border-blush-500/30 p-5">
            <h2 className="flex items-center gap-2 text-lg text-blush-400">
              <Trash2 className="size-4" aria-hidden="true" />
              Delete your account
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-mist">
              This erases your number and PIN immediately and cannot be undone. Every match you are
              part of is destroyed for both people — they will simply see it disappear, with no
              message explaining why.
            </p>

            {confirming ? (
              <div className="mt-4 space-y-3">
                <label className="block text-sm">
                  <span className="mb-1.5 block text-mist">
                    Type <span className="font-mono text-cream">DELETE</span> to confirm
                  </span>
                  <input
                    value={deletePhrase}
                    onChange={(event) => setDeletePhrase(event.target.value)}
                    autoComplete="off"
                    className="field font-mono"
                  />
                </label>
                <div className="flex gap-2">
                  <button
                    onClick={() => void deleteAccount()}
                    disabled={busy || deletePhrase !== 'DELETE'}
                    className="flex-1 rounded-xl bg-blush-600 px-5 py-3 font-semibold transition hover:bg-blush-500 disabled:opacity-50"
                  >
                    {busy ? 'Deleting…' : 'Delete permanently'}
                  </button>
                  <button
                    onClick={() => {
                      setConfirming(false)
                      setDeletePhrase('')
                    }}
                    className="rounded-xl border border-violet-400/25 px-5 py-3 font-semibold text-mist hover:text-cream"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <button
                onClick={() => setConfirming(true)}
                className="mt-4 rounded-xl border border-blush-500/40 px-4 py-2.5 text-sm font-semibold text-blush-400 hover:bg-blush-600/10"
              >
                Delete my account
              </button>
            )}
          </section>
        </div>
      ) : null}

      <nav className="mt-8 flex gap-5 text-sm text-mist">
        <Link href="/terms" className="underline underline-offset-4 hover:text-cream">
          Terms
        </Link>
        <Link href="/privacy" className="underline underline-offset-4 hover:text-cream">
          Privacy
        </Link>
      </nav>
    </main>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-mist">{label}</dt>
      <dd className="text-right text-cream">{value}</dd>
    </div>
  )
}
