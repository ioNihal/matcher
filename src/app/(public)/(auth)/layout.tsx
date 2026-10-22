import type { ReactNode } from 'react'
import { redirect } from 'next/navigation'
import { getAuthenticatedUser } from '@/lib/session'

/**
 * Signed-out-only tier: /login, /register, /forgot-pin.
 *
 * A visitor who already has a valid session has no business on these pages, and the
 * sign-in form in particular is actively misleading to them — they would type a PIN
 * into a page that is about to discard it. So they are sent to their slots.
 *
 * This check verifies the session against the database instead of trusting the cookie's
 * presence, which is what `proxy.ts` is restricted to. That distinction is load-bearing:
 * a stale or forged cookie fails here, renders the sign-in form as normal, and — since
 * nothing cleared or honoured it — never re-enters this redirect. A presence-based
 * check would bounce such a visitor between here and the member layout indefinitely,
 * because cookie writes are not permitted from a layout and so the stale value can
 * never be cleared at this point.
 *
 * URLs are unaffected by the `(auth)` grouping; it exists only to scope this guard.
 */
export default async function AuthLayout({ children }: { children: ReactNode }) {
  const user = await getAuthenticatedUser()
  if (user) redirect('/dashboard')

  return <>{children}</>
}
