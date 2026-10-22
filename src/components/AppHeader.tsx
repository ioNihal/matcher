'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { LogOut } from 'lucide-react'
import { Wordmark } from '@/components/Wordmark'
import { NavLinks, type NavItem } from '@/components/SiteHeader'
import { apiFetch, jsonBody, ApiRequestError } from '@/lib/client-api'
import { maskPhone } from '@/lib/phone'

export function AppHeader({
  phone,
  navItems,
}: {
  phone: string
  navItems: NavItem[]
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)

  async function signOut() {
    setBusy(true)
    try {
      await apiFetch('/api/auth/logout', { method: 'POST', ...jsonBody({ all: false }) })
    } catch (cause) {
      if (!(cause instanceof ApiRequestError)) {
        setBusy(false)
        return
      }
    }
    router.replace('/login')
    router.refresh()
  }

  return (
    <header className="sticky top-0 z-30 border-b border-violet-400/10 bg-plum-950/85 backdrop-blur">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-3">
        <div className="flex items-center gap-4">
          <Wordmark href="/dashboard" />
          <NavLinks items={navItems} className="hidden sm:block" />
        </div>

        <div className="flex items-center gap-2">
          <span className="hidden font-mono text-xs text-mist md:inline">{maskPhone(phone)}</span>
          <button
            onClick={() => void signOut()}
            disabled={busy}
            className="btn-ghost px-3 py-1.5 text-sm"
          >
            <LogOut className="size-4" aria-hidden="true" />
            {busy ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      </div>
      <NavLinks items={navItems} className="border-t border-violet-400/10 px-5 py-1 sm:hidden" />
    </header>
  )
}

export const memberNav: NavItem[] = [
  { href: '/dashboard', label: 'Dashboard' },
  { href: '/settings', label: 'Settings' },
]
