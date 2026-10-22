'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { LogOut, ShieldCheck } from 'lucide-react'
import { Wordmark } from '@/components/Wordmark'
import { apiFetch, jsonBody, ApiRequestError } from '@/lib/client-api'

export function AdminHeader({ email }: { email: string }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)

  async function signOut() {
    setBusy(true)
    try {
      await apiFetch('/api/admin/auth/logout', { method: 'POST', ...jsonBody({}) })
    } catch (cause) {
      if (!(cause instanceof ApiRequestError)) {
        setBusy(false)
        return
      }
    }
    router.replace('/admin/login')
    router.refresh()
  }

  return (
    <header className="sticky top-0 z-30 border-b border-violet-400/10 bg-plum-950/90 backdrop-blur">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-3">
        <div className="flex items-center gap-3">
          <Wordmark href="/admin" />
          <span className="inline-flex items-center gap-1.5 border-l border-violet-400/20 pl-3 text-xs uppercase tracking-wider text-blush-300">
            <ShieldCheck className="size-4" aria-hidden="true" />
            Operator
          </span>
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden text-sm text-mist sm:inline">{email}</span>
          <button
            onClick={() => void signOut()}
            disabled={busy}
            className="btn-ghost px-3 py-1.5 text-sm"
            title="Sign out of the admin console"
          >
            <LogOut className="size-4" aria-hidden="true" />
            {busy ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      </div>
    </header>
  )
}