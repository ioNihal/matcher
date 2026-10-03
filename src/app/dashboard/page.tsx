'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Heart, Lock, Sparkles, Clock, LogOut, Plus } from 'lucide-react'
import { DigitInput } from '@/components/DigitInput'
import { FormError } from '@/components/PhoneVerification'
import { apiFetch, jsonBody, ApiRequestError } from '@/lib/client-api'

// Mirrors `SlotView` in src/lib/matching.ts.
type SlotStatus = 'EMPTY' | 'ACTIVE' | 'MATCHED' | 'EXPIRED'
interface Slot {
  slotIndex: number
  status: SlotStatus
  cooldownUntil: string | null
  createdAt: string | null
  matchedAt: string | null
}
interface Match {
  id: string
  matchedAt: string
  partnerPhone: string
  mySlotIndex: number
}

interface DashboardData {
  slots: Slot[]
  maxSlots: number
  cooldownDays: number
  matches: Match[]
  phoneLast2: string
  isAdmin: boolean
}

export default function DashboardPage() {
  const router = useRouter()
  const [data, setData] = useState<DashboardData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [activeSlot, setActiveSlot] = useState<number | null>(null)

  const load = useCallback(async () => {
    try {
      // Two endpoints because they answer different questions and have different
      // privacy shapes: slots are entirely private, matches are the only place a
      // second person's number appears.
      const [slotsRes, matchesRes, meRes] = await Promise.all([
        apiFetch<Omit<DashboardData, 'matches' | 'phoneLast2' | 'isAdmin'>>('/api/me/slots'),
        apiFetch<{ matches: Match[] }>('/api/me/matches'),
        apiFetch<{ phoneLast2: string; isAdmin: boolean }>('/api/me'),
      ])
      setData({ ...slotsRes, ...matchesRes, ...meRes })
    } catch (cause) {
      if (cause instanceof ApiRequestError && cause.status === 401) {
        router.replace('/login')
        return
      }
      setError(cause instanceof Error ? cause.message : 'Could not load your dashboard.')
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

  if (error) {
    return (
      <Shell>
        <FormError message={error} />
        <button
          onClick={() => void load()}
          className="mt-4 w-full rounded-xl border border-violet-400/25 px-5 py-3.5 font-semibold"
        >
          Try again
        </button>
      </Shell>
    )
  }

  if (!data) {
    return (
      <Shell>
        <Skeleton />
      </Shell>
    )
  }

  return (
    <Shell>
      <header className="mb-8 flex items-start justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-blush-400">
            Your slots
          </p>
          <h1 className="mt-1.5 text-3xl">
            Ending <span className="text-mist">••{data.phoneLast2}</span>
          </h1>
        </div>
        <div className="flex gap-2">
          {data.isAdmin ? (
            <Link
              href="/admin"
              className="rounded-lg border border-violet-400/25 px-3 py-2 text-sm text-mist hover:text-cream"
            >
              Admin
            </Link>
          ) : null}
          <button
            onClick={() => void signOut()}
            aria-label="Sign out"
            className="rounded-lg border border-violet-400/25 p-2 text-mist hover:text-cream"
          >
            <LogOut className="size-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      {data.matches.length > 0 ? <Matches matches={data.matches} /> : null}

      <section aria-label="Your slots">
        <div className="space-y-3">
          {data.slots.map((slot) => (
            <SlotCard
              key={slot.slotIndex}
              slot={slot}
              cooldownDays={data.cooldownDays}
              onOpen={() => setActiveSlot(slot.slotIndex)}
            />
          ))}
        </div>
      </section>

      <p className="mt-6 text-xs leading-relaxed text-mist/70">
        A slot locks the moment you submit, and unlocks after {data.cooldownDays} days if nobody
        adds you back. Matches never expire, and cannot be withdrawn.
      </p>

      {activeSlot === null ? null : (
        <AddCrushDialog
          slotIndex={activeSlot}
          onClose={() => setActiveSlot(null)}
          onDone={() => {
            setActiveSlot(null)
            void load()
          }}
        />
      )}
    </Shell>
  )
}

function Matches({ matches }: { matches: Match[] }) {
  return (
    <section aria-label="Your matches" className="mb-8">
      <h2 className="mb-3 flex items-center gap-2 text-xl text-lime-300">
        <Sparkles className="size-5" aria-hidden="true" />
        {matches.length === 1 ? 'You have a match' : `You have ${matches.length} matches`}
      </h2>

      <ul className="space-y-3">
        {matches.map((match) => (
          <li
            key={match.id}
            className="card animate-ring flex items-center justify-between border-lime-400/40 p-5"
          >
            <div>
              {/* The partner's number, shown because a match is mutual by definition. */}
              <p className="font-display text-2xl">{match.partnerPhone}</p>
              <p className="mt-0.5 text-xs text-mist">
                Matched {formatDate(match.matchedAt)} · slot {match.mySlotIndex}
              </p>
            </div>
            <Heart className="size-8 fill-lime-400 text-lime-400" aria-hidden="true" />
          </li>
        ))}
      </ul>
    </section>
  )
}

function SlotCard({
  slot,
  cooldownDays,
  onOpen,
}: {
  slot: Slot
  cooldownDays: number
  onOpen: () => void
}) {
  if (slot.status === 'MATCHED') {
    return (
      <div className="card flex items-center gap-4 border-lime-400/40 p-5">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-lime-400/15 text-lime-400">
          <Heart className="size-5 fill-current" aria-hidden="true" />
        </span>
        <div>
          <p className="font-semibold">Slot {slot.slotIndex} matched</p>
          <p className="text-xs text-mist">{formatDate(slot.matchedAt)} — held permanently</p>
        </div>
      </div>
    )
  }

  if (slot.status === 'ACTIVE' && slot.cooldownUntil) {
    return (
      <div className="card flex items-center gap-4 p-5">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-violet-500/15 text-violet-400">
          <Lock className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="font-semibold">Slot {slot.slotIndex} is filled</p>
          <Countdown target={slot.cooldownUntil} />
        </div>
      </div>
    )
  }

  return (
    <button
      onClick={onOpen}
      className="card group flex w-full items-center gap-4 p-5 text-left transition hover:border-violet-400/40"
    >
      <span className="flex size-11 shrink-0 items-center justify-center rounded-full border border-dashed border-violet-400/40 text-violet-400 transition group-hover:bg-violet-500/10">
        <Plus className="size-5" aria-hidden="true" />
      </span>
      <div>
        <p className="font-semibold">Slot {slot.slotIndex} is free</p>
        <p className="text-xs text-mist">
          Add a number · locks for {cooldownDays} days
        </p>
      </div>
    </button>
  )
}

/**
 * Live countdown.
 *
 * Rendered from a timestamp rather than a server-computed "29 days left", so the
 * number ticks down without polling. If the browser clock is wrong the figure is
 * only ever cosmetic — the server independently enforces the cooldown.
 */
function Countdown({ target }: { target: string }) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    // A minute is the resolution anyone cares about here; ticking faster would
    // just burn battery.
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [])

  const remaining = new Date(target).getTime() - now
  if (remaining <= 0) return <p className="text-xs text-lime-300">Free now</p>

  const days = Math.floor(remaining / 86_400_000)
  const hours = Math.floor((remaining % 86_400_000) / 3_600_000)
  const minutes = Math.floor((remaining % 3_600_000) / 60_000)

  const parts = useMemo(() => {
    const out: string[] = []
    if (days > 0) out.push(`${days}d`)
    if (hours > 0 || days > 0) out.push(`${hours}h`)
    out.push(`${minutes}m`)
    return out.join(' ')
  }, [days, hours, minutes])

  return (
    <p className="text-xs text-mist">
      <Clock className="mr-1 inline size-3" aria-hidden="true" />
      Unlocks in {parts}
    </p>
  )
}

function AddCrushDialog({
  slotIndex,
  onClose,
  onDone,
}: {
  slotIndex: number
  onClose: () => void
  onDone: () => void
}) {
  const [phone, setPhone] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [matched, setMatched] = useState(false)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const result = await apiFetch<{ status: 'PENDING' | 'MATCHED' }>('/api/me/slots', {
        method: 'POST',
        ...jsonBody({ targetPhone: phone, slotIndex }),
      })
      if (result.status === 'MATCHED') {
        // Hold the dialog open on a match: it is the one moment worth celebrating,
        // and closing it immediately would hide the result.
        setMatched(true)
      } else {
        onDone()
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save that number.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-40 grid place-items-end bg-plum-950/80 p-4 backdrop-blur-sm sm:place-items-center"
      role="dialog"
      aria-modal="true"
      aria-label={`Add a number to slot ${slotIndex}`}
    >
      <div className="card w-full max-w-sm p-6">
        {matched ? (
          <div className="text-center">
            <Heart className="mx-auto size-14 fill-lime-400 text-lime-400" aria-hidden="true" />
            <h2 className="mt-4 text-3xl text-lime-300">It is a match</h2>
            <p className="mt-2 text-sm text-mist">
              They had already added this number. We have texted you both.
            </p>
            <button
              onClick={onDone}
              className="mt-6 w-full rounded-xl bg-lime-400 px-5 py-3.5 font-semibold text-plum-950"
            >
              See my matches
            </button>
          </div>
        ) : (
          <form onSubmit={submit}>
            <h2 className="text-2xl">Slot {slotIndex}</h2>
            <p className="mt-1.5 text-sm text-mist">
              Whichever number this is, they will not be told that you added them.
            </p>

            <label className="mt-5 block">
              <span className="mb-1.5 block text-sm font-medium text-mist">Their mobile number</span>
              <DigitInput
                value={phone}
                onValueChange={setPhone}
                disabled={busy}
                autoFocus
                placeholder="98765 43210"
                aria-invalid={Boolean(error)}
              />
            </label>

            {error ? (
              <div className="mt-3">
                <FormError message={error} />
              </div>
            ) : null}

            <button
              type="submit"
              disabled={busy || phone.replace(/\D/g, '').length < 10}
              aria-busy={busy}
              className="mt-5 w-full rounded-xl bg-violet-500 px-5 py-3.5 font-semibold transition hover:bg-violet-400 disabled:opacity-50"
            >
              {busy ? 'Saving…' : 'Add to this slot'}
            </button>

            <button
              type="button"
              onClick={onClose}
              className="mt-2 w-full rounded-xl px-5 py-3 text-sm text-mist hover:text-cream"
            >
              Cancel
            </button>
          </form>
        )}
      </div>
    </div>
  )
}

function Shell({ children }: { children: React.ReactNode }) {
  return <main className="shell min-h-dvh py-8">{children}</main>
}

function Skeleton() {
  return (
    <div aria-busy="true" aria-label="Loading">
      <div className="h-8 w-40 animate-pulse rounded-lg bg-plum-800" />
      <div className="mt-8 space-y-3">
        {[0, 1, 2].map((index) => (
          <div key={index} className="h-24 animate-pulse rounded-card bg-plum-800/70" />
        ))}
      </div>
    </div>
  )
}

function formatDate(iso: string | null): string {
  if (!iso) return ''
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
}
