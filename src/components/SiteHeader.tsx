'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Wordmark } from '@/components/Wordmark'

export interface NavItem {
  href: string
  label: string
}

/**
 * Horizontal navigation with a real active state.
 *
 * `usePathname` rather than a prop, because the alternative — each page passing its own
 * "am I active" boolean — is exactly how a nav ends up with every item highlighted on
 * every page. `aria-current="page"` is what screen readers announce, so the styling and
 * the accessibility come from the same source of truth.
 */
export function NavLinks({ items, className = '' }: { items: NavItem[]; className?: string }) {
  const pathname = usePathname()

  return (
    <nav className={className}>
      <ul className="flex items-center gap-1">
        {items.map((item) => {
          const active =
            pathname === item.href || (item.href !== '/' && pathname.startsWith(`${item.href}/`))

          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={[
                  'rounded-lg px-3 py-2 text-sm transition',
                  active
                    ? 'bg-violet-500/25 font-semibold text-cream'
                    : 'text-mist hover:bg-violet-500/10 hover:text-cream',
                ].join(' ')}
              >
                {item.label}
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

/**
 * Header for signed-out pages: the brand, a way into the app, and the privacy link.
 *
 * Kept free of sign-in state so it renders identically whether or not someone happens
 * to have a session cookie, which avoids a flash of the wrong header.
 */
export function SiteHeader() {
  return (
    <header className="sticky top-0 z-30 border-b border-violet-400/10 bg-plum-950/85 backdrop-blur">
      <div className="shell flex items-center justify-between gap-4 py-4">
        <Wordmark />

        <nav aria-label="Primary" className="flex items-center gap-1 sm:gap-2">
          <Link
            href="/privacy"
            className="rounded-lg px-3 py-2 text-sm text-mist transition hover:bg-violet-500/10 hover:text-cream"
          >
            Privacy
          </Link>
          <Link href="/login" className="rounded-lg px-3 py-2 text-sm text-mist transition hover:bg-violet-500/10 hover:text-cream">
            Sign in
          </Link>
          <Link href="/register" className="btn-primary ml-1 py-2 text-sm">
            Create account
          </Link>
        </nav>
      </div>
    </header>
  )
}
