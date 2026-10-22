import type { ReactNode } from 'react'
import { redirect } from 'next/navigation'
import { getAuthenticatedUser } from '@/lib/session'
import { AppHeader, memberNav } from '@/components/AppHeader'
import { SiteFooter } from '@/components/SiteFooter'

/**
 * Signed-in pages.
 *
 * This is the real access check, and it happens once for the whole subtree instead of
 * per page. `getAuthenticatedUser` verifies the session token against the database, so
 * this rejects a forged cookie as well as a missing one — which the cookie-presence
 * check in `proxy.ts` cannot do.
 *
 * `proxy.ts` is still worth having: it saves an unauthenticated visitor from
 * downloading a shell that would immediately bounce them. It is the optimisation, and
 * this is the boundary.
 */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await getAuthenticatedUser()

  if (!user) {
    redirect('/login')
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader phone={user.phone} navItems={memberNav} />
      <div className="flex-1">{children}</div>
      <SiteFooter />
    </div>
  )
}
