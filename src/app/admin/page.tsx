'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { MessageSquareText, RefreshCw, ShieldAlert, Trash2 } from 'lucide-react'
import { FormError } from '@/components/PhoneVerification'
import { apiFetch, jsonBody, ApiRequestError } from '@/lib/client-api'

type Tab = 'overview' | 'users' | 'crushes' | 'matches' | 'sms' | 'settings'

interface Stats {
  users: { total: number; active: number; blocked: number; new24h: number; new7d: number }
  crushes: { total: number; active: number }
  matches: { total: number; last24h: number }
  sms: { total: number; sent: number; failed: number; queued: number }
  otpRows: number
  conversionRate: number
}

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'users', label: 'Users' },
  { id: 'crushes', label: 'Crushes' },
  { id: 'matches', label: 'Matches' },
  { id: 'sms', label: 'SMS' },
  { id: 'settings', label: 'Settings' },
]

/**
 * Operational dashboard.
 *
 * This is the one screen in the product that is allowed to show full phone numbers
 * and one-sided crushes. That asymmetry is the deliberate trade the privacy model
 * makes: an operator can act on a support complaint, while no user can ever act on
 * anyone else's entry.
 */
export default function AdminPage() {
  const router = useRouter()
  const [tab, setTab] = useState<Tab>('overview')
  const [stats, setStats] = useState<Stats | null>(null)
  const [error, setError] = useState<string | null>(null)

  const loadStats = useCallback(async () => {
    try {
      setStats(await apiFetch<Stats>('/api/admin/stats'))
    } catch (cause) {
      if (cause instanceof ApiRequestError && (cause.status === 401 || cause.status === 403)) {
        router.replace('/dashboard')
        return
      }
      setError(cause instanceof Error ? cause.message : 'Could not load statistics.')
    }
  }, [router])

  useEffect(() => {
    void loadStats()
  }, [loadStats])

  return (
    // The shell header, nav and footer come from `admin/layout.tsx`, which also enforces
    // the admin check server-side.
    <main className="flex-1 py-8">
      <div className="mx-auto w-full max-w-6xl px-5">
        <header className="mb-6">
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-blush-400">
            Operations
          </p>
          <h1 className="mt-1 text-3xl">Find My Crush admin</h1>
        </header>

        <div className="mb-6 flex items-start gap-3 rounded-xl border border-blush-500/30 bg-blush-600/10 p-4 text-sm text-mist">
          <ShieldAlert className="mt-0.5 size-4 shrink-0 text-blush-400" aria-hidden="true" />
          <p>
            This screen exposes full phone numbers and one-sided crushes. It exists for support and
            abuse handling only, and every administrative change is written to the audit log.
          </p>
        </div>

        {error ? <FormError message={error} /> : null}

        <nav className="mb-6 flex flex-wrap gap-2">
          {TABS.map(({ id, label }) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              aria-current={tab === id ? 'page' : undefined}
              className={[
                'rounded-lg px-4 py-2 text-sm font-medium transition',
                tab === id
                  ? 'bg-violet-500 text-cream'
                  : 'border border-violet-400/20 text-mist hover:text-cream',
              ].join(' ')}
            >
              {label}
            </button>
          ))}
        </nav>

        {tab === 'overview' ? <Overview stats={stats} /> : null}
        {tab === 'users' ? <Users /> : null}
        {tab === 'crushes' ? <Crushes /> : null}
        {tab === 'matches' ? <Matches /> : null}
        {tab === 'sms' ? <SmsLog /> : null}
        {tab === 'settings' ? <SystemSettings /> : null}
      </div>
    </main>
  )
}

function Overview({ stats }: { stats: Stats | null }) {
  if (!stats) return <Loading />

  const tiles = [
    { label: 'Registered users', value: stats.users.total, hint: `${stats.users.new24h} in 24h` },
    { label: 'Active accounts', value: stats.users.active, hint: `${stats.users.blocked} blocked` },
    { label: 'Crushes submitted', value: stats.crushes.total, hint: `${stats.crushes.active} live` },
    { label: 'Matches', value: stats.matches.total, hint: `${stats.matches.last24h} in 24h` },
    { label: 'Match rate', value: `${stats.conversionRate}%`, hint: 'matches per crush' },
    { label: 'SMS sent', value: stats.sms.sent, hint: `${stats.sms.failed} failed · ${stats.sms.queued} queued` },
  ]

  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {tiles.map((tile) => (
        <div key={tile.label} className="card p-5">
          <p className="text-xs uppercase tracking-[0.18em] text-mist">{tile.label}</p>
          <p className="mt-2 font-display text-3xl tabular-nums">{tile.value}</p>
          <p className="mt-1 text-xs text-mist/70">{tile.hint}</p>
        </div>
      ))}
    </div>
  )
}

interface AdminUser {
  id: string
  phoneDisplay: string
  status: string
  failedLogins: number
  lockedUntil: string | null
  createdAt: string
  lastLoginAt: string | null
  _count: { crushes: number; sessions: number }
}

function Users() {
  const [status, setStatus] = useState<'ACTIVE' | 'BLOCKED'>('ACTIVE')
  const [query, setQuery] = useState('')
  const [rows, setRows] = useState<AdminUser[]>([])
  const [total, setTotal] = useState(0)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setError(null)
    try {
      const params = new URLSearchParams({ status, perPage: '50' })
      if (query.trim()) params.set('query', query.trim())
      const result = await apiFetch<{ users: AdminUser[]; total: number }>(
        `/api/admin/users?${params.toString()}`,
      )
      setRows(result.users)
      setTotal(result.total)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load users.')
    }
  }, [status, query])

  useEffect(() => {
    void load()
  }, [load])

  async function act(userId: string, action: 'block' | 'unblock') {
    setBusyId(userId)
    setError(null)
    try {
      await apiFetch('/api/admin/users', { method: 'PATCH', ...jsonBody({ userId, action }) })
      await load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'That action failed.')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <section>
      <div className="mb-4 flex flex-wrap gap-3">
        <label className="flex-1">
          <span className="sr-only">Search by number</span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search by number"
            className="field"
          />
        </label>
        <select
          value={status}
          onChange={(event) => setStatus(event.target.value as 'ACTIVE' | 'BLOCKED')}
          aria-label="Filter by status"
          className="field w-auto"
        >
          <option value="ACTIVE">Active</option>
          <option value="BLOCKED">Blocked</option>
        </select>
        <button onClick={() => void load()} className="rounded-xl border border-violet-400/25 px-4 text-sm">
          Refresh
        </button>
      </div>

      {error ? <FormError message={error} /> : null}

      <p className="mb-2 text-xs text-mist/70">{total} accounts</p>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-xs uppercase tracking-wider text-mist">
            <tr>
              <th className="py-2 pr-4">Number</th>
              <th className="py-2 pr-4">Status</th>
              <th className="py-2 pr-4">Crushes</th>
              <th className="py-2 pr-4">Joined</th>
              <th className="py-2">Action</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((user) => (
              <tr key={user.id} className="border-t border-violet-400/10">
                <td className="py-2.5 pr-4 font-mono">{user.phoneDisplay}</td>
                <td className="py-2.5 pr-4">
                  <span
                    className={
                      user.status === 'BLOCKED' ? 'text-blush-400' : 'text-lime-300'
                    }
                  >
                    {user.status.toLowerCase()}
                  </span>
                  {user.lockedUntil && new Date(user.lockedUntil) > new Date() ? (
                    <span className="ml-2 text-xs text-mist">locked</span>
                  ) : null}
                </td>
                <td className="py-2.5 pr-4 tabular-nums">{user._count.crushes}</td>
                <td className="py-2.5 pr-4 text-mist">
                  {new Date(user.createdAt).toLocaleDateString('en-IN')}
                </td>
                <td className="py-2.5">
                  <button
                    disabled={busyId === user.id}
                    onClick={() => void act(user.id, user.status === 'BLOCKED' ? 'unblock' : 'block')}
                    className="rounded-lg border border-violet-400/25 px-3 py-1.5 text-xs disabled:opacity-40"
                  >
                    {user.status === 'BLOCKED' ? 'Unblock' : 'Block'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function Crushes() {
  const [rows, setRows] = useState<
    Array<{
      id: string
      slotIndex: number
      ownerPhoneDisplay: string
      targetPhoneDisplay: string
      targetRegistered: boolean
      status: string
      createdAt: string
    }>
  >([])

  useEffect(() => {
    apiFetch<{ crushes: typeof rows }>('/api/admin/crushes')
      .then((result) => setRows(result.crushes))
      .catch(() => setRows([]))
  }, [])

  return (
    <section>
      <p className="mb-3 text-xs text-mist/70">
        Read-only. Includes one-sided crushes — the data no user can ever see.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-xs uppercase tracking-wider text-mist">
            <tr>
              <th className="py-2 pr-4">From</th>
              <th className="py-2 pr-4">To</th>
              <th className="py-2 pr-4">Slot</th>
              <th className="py-2 pr-4">Status</th>
              <th className="py-2">Registered?</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-t border-violet-400/10">
                <td className="py-2.5 pr-4 font-mono">{row.ownerPhoneDisplay}</td>
                <td className="py-2.5 pr-4 font-mono">{row.targetPhoneDisplay}</td>
                <td className="py-2.5 pr-4 tabular-nums">{row.slotIndex}</td>
                <td className="py-2.5 pr-4">
                  <span className={row.status === 'MATCHED' ? 'text-lime-300' : 'text-mist'}>
                    {row.status.toLowerCase()}
                  </span>
                </td>
                <td className="py-2.5 text-mist">{row.targetRegistered ? 'yes' : 'not yet'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function Matches() {
  const [rows, setRows] = useState<
    Array<{
      id: string
      lowUserPhone: string
      highUserPhone: string
      createdAt: string
      notificationsQueued: number
    }>
  >([])

  useEffect(() => {
    apiFetch<{ matches: typeof rows }>('/api/admin/matches')
      .then((result) => setRows(result.matches))
      .catch(() => setRows([]))
  }, [])

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="text-xs uppercase tracking-wider text-mist">
          <tr>
            <th className="py-2 pr-4">One side</th>
            <th className="py-2 pr-4">Other side</th>
            <th className="py-2 pr-4">Matched</th>
            <th className="py-2">Texts sent</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-t border-violet-400/10">
              <td className="py-2.5 pr-4 font-mono">{row.lowUserPhone}</td>
              <td className="py-2.5 pr-4 font-mono">{row.highUserPhone}</td>
              <td className="py-2.5 pr-4 text-mist">
                {new Date(row.createdAt).toLocaleString('en-IN')}
              </td>
              <td className="py-2.5 tabular-nums">{row.notificationsQueued} / 2</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function SmsLog() {
  const [status, setStatus] = useState('')
  const [rows, setRows] = useState<
    Array<{
      id: string
      toPhoneDisplay: string
      template: string
      status: string
      attempts: number
      provider: string
      lastError: string | null
      createdAt: string
    }>
  >([])

  const load = useCallback(async () => {
    const params = new URLSearchParams({ perPage: '50' })
    if (status) params.set('status', status)
    try {
      const result = await apiFetch<{ messages: typeof rows }>(`/api/admin/sms?${params.toString()}`)
      setRows(result.messages)
    } catch {
      setRows([])
    }
  }, [status])

  useEffect(() => {
    void load()
  }, [load])

  return (
    <section>
      <MockSmsInbox />

      <select
        value={status}
        onChange={(event) => setStatus(event.target.value)}
        aria-label="Filter SMS by status"
        className="field mb-4 w-auto"
      >
        <option value="">All statuses</option>
        <option value="QUEUED">Queued</option>
        <option value="SENT">Sent</option>
        <option value="FAILED">Failed</option>
        <option value="SKIPPED">Skipped</option>
      </select>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-xs uppercase tracking-wider text-mist">
            <tr>
              <th className="py-2 pr-4">To</th>
              <th className="py-2 pr-4">Type</th>
              <th className="py-2 pr-4">Status</th>
              <th className="py-2 pr-4">Tries</th>
              <th className="py-2">When</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-t border-violet-400/10">
                <td className="py-2.5 pr-4 font-mono">{row.toPhoneDisplay}</td>
                <td className="py-2.5 pr-4 text-mist">
                  {row.template === 'OTP_VERIFY' ? 'verification code' : 'match'}
                </td>
                <td className="py-2.5 pr-4">
                  <span className={row.status === 'SENT' ? 'text-lime-300' : 'text-blush-400'}>
                    {row.status.toLowerCase()}
                  </span>
                </td>
                <td className="py-2.5 pr-4 tabular-nums">{row.attempts}</td>
                <td className="py-2.5 text-mist">
                  {new Date(row.createdAt).toLocaleString('en-IN')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

interface MockSmsMessage {
  id: string
  at: string
  toMasked: string
  body: string
  kind: 'OTP' | 'MATCH'
  purpose: string
}

function MockSmsInbox() {
  const [enabled, setEnabled] = useState(false)
  const [messages, setMessages] = useState<MockSmsMessage[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const result = await apiFetch<{ enabled: boolean; messages: MockSmsMessage[] }>(
        '/api/admin/mock-sms',
      )
      setEnabled(result.enabled)
      setMessages(result.messages)
      setError(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load the mock inbox.')
    }
  }, [])

  useEffect(() => {
    void load()
    const interval = window.setInterval(() => void load(), 8000)
    return () => window.clearInterval(interval)
  }, [load])

  async function clear() {
    setBusy(true)
    setError(null)
    try {
      await apiFetch('/api/admin/mock-sms', { method: 'DELETE', ...jsonBody({}) })
      await load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not clear the mock inbox.')
    } finally {
      setBusy(false)
    }
  }

  if (!enabled && !error) return null

  return (
    <section className="mb-8 border-y border-violet-400/20 py-5" aria-label="Mock SMS inbox">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center border border-lime-300/30 bg-lime-300/10 text-lime-200">
            <MessageSquareText className="size-5" aria-hidden="true" />
          </span>
          <div>
            <h2 className="font-display text-xl">Preview SMS inbox</h2>
            <p className="text-xs text-mist">Mock messages only · refreshes every 8 seconds</p>
          </div>
        </div>
        {enabled ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void load()}
              className="btn-ghost size-10 justify-center p-0"
              title="Refresh mock SMS"
              aria-label="Refresh mock SMS"
            >
              <RefreshCw className="size-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => void clear()}
              disabled={busy || messages.length === 0}
              className="btn-ghost size-10 justify-center p-0 text-blush-300 disabled:opacity-40"
              title="Clear mock SMS"
              aria-label="Clear mock SMS"
            >
              <Trash2 className="size-4" aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </div>

      {error ? <div className="mt-4"><FormError message={error} /></div> : null}

      {enabled && messages.length === 0 ? (
        <p className="mt-5 border border-dashed border-violet-400/25 px-4 py-6 text-center text-sm text-mist">
          No mock messages yet.
        </p>
      ) : null}

      {enabled && messages.length > 0 ? (
        <ol className="mt-4 divide-y divide-violet-400/10 border-y border-violet-400/10">
          {messages.map((message) => (
            <li key={message.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                  <span className="font-mono text-cream">{message.toMasked}</span>
                  <span className="uppercase tracking-wider text-lime-200">
                    {message.kind === 'OTP' ? `Verification · ${message.purpose}` : 'Match notice'}
                  </span>
                </div>
                <p className="mt-2 max-w-2xl border-l-2 border-lime-300/50 bg-plum-900/70 px-4 py-3 text-sm leading-relaxed text-cream">
                  {message.body}
                </p>
              </div>
              <time className="shrink-0 text-xs tabular-nums text-mist/70 sm:pt-1">
                {new Date(message.at).toLocaleString('en-IN')}
              </time>
            </li>
          ))}
        </ol>
      ) : null}
    </section>
  )
}

type SettingsShape = Record<string, number | boolean>

function SystemSettings() {
  const [settings, setSettings] = useState<SettingsShape | null>(null)
  const [bounds, setBounds] = useState<Record<string, { min: number; max: number }>>({})
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    apiFetch<{ settings: SettingsShape; bounds: typeof bounds }>('/api/admin/settings')
      .then((result) => {
        setSettings(result.settings)
        setBounds(result.bounds)
      })
      .catch((cause: Error) => setError(cause.message))
  }, [])

  async function save() {
    if (!settings) return
    setBusy(true)
    setError(null)
    setSaved(false)
    try {
      // Sends the whole set rather than a diff. These are a dozen knobs and the
      // endpoint validates each, so a partial diff would be more code for no gain.
      const result = await apiFetch<{ settings: SettingsShape }>('/api/admin/settings', {
        method: 'PATCH',
        ...jsonBody({ updates: settings }),
      })
      setSettings(result.settings)
      setSaved(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save settings.')
    } finally {
      setBusy(false)
    }
  }

  if (!settings) return error ? <FormError message={error} /> : <Loading />

  return (
    <section className="max-w-2xl">
      <p className="mb-4 text-sm text-mist">
        Changing the cooldown affects new submissions only. Slots already filled keep the cooldown
        they were created with.
      </p>

      <div className="grid gap-4 sm:grid-cols-2">
        {Object.entries(settings).map(([key, value]) => {
          const bound = bounds[key]
          return (
            <label key={key} className="block text-sm">
              <span className="mb-1 block text-mist">{key}</span>
              <input
                type={typeof value === 'boolean' ? 'checkbox' : 'number'}
                checked={typeof value === 'boolean' ? (value as boolean) : undefined}
                value={typeof value === 'boolean' ? undefined : (value as number)}
                min={bound?.min}
                max={bound?.max}
                step={typeof value === 'number' && !Number.isInteger(value as number) ? 0.1 : 1}
                onChange={(event) =>
                  setSettings((current) => {
                    if (!current) return current
                    const next: SettingsShape = { ...current }
                    next[key] =
                      typeof value === 'boolean'
                        ? event.target.checked
                        : Number(event.target.value)
                    return next
                  })
                }
                className="field"
              />
              {bound ? (
                <span className="mt-1 block text-xs text-mist/60">
                  {bound.min}–{bound.max}
                </span>
              ) : null}
            </label>
          )
        })}
      </div>

      {error ? (
        <div className="mt-4">
          <FormError message={error} />
        </div>
      ) : null}
      {saved ? <p className="mt-4 text-sm text-lime-300">Saved.</p> : null}

      <button
        onClick={() => void save()}
        disabled={busy}
        className="mt-6 rounded-xl bg-violet-500 px-6 py-3 font-semibold transition hover:bg-violet-400 disabled:opacity-50"
      >
        {busy ? 'Saving…' : 'Save settings'}
      </button>
    </section>
  )
}

function Loading() {
  return (
    <div aria-busy="true" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {[0, 1, 2, 3, 4, 5].map((index) => (
        <div key={index} className="h-28 animate-pulse rounded-card bg-plum-800/70" />
      ))}
    </div>
  )
}
