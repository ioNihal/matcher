import { NextResponse, type NextRequest } from 'next/server'

/**
 * Cookie-presence routing for pages that should not be rendered without a session.
 *
 * This is a UX shortcut only — it saves an unauthenticated visitor from rendering a
 * dashboard shell that would immediately bounce them. It is explicitly NOT the
 * security boundary:
 *
 *  - the cookie value is never verified here, only checked for presence
 *  - a forged or expired cookie gets past this file and is then rejected by
 *    `requireUser()` in the page's own data fetch
 *
 * Real access control lives at the data layer, where the session token is hashed
 * and looked up on every request.
 */
const SESSION_COOKIE = 'fmc_session'

/** Pages that redirect to sign-in when no session cookie is present. */
const PROTECTED = ['/dashboard', '/settings', '/admin']

export function proxy(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl
  const hasSession = Boolean(request.cookies.get(SESSION_COOKIE)?.value)

  if (!hasSession && PROTECTED.some((path) => pathname === path || pathname.startsWith(`${path}/`))) {
    const url = request.nextUrl.clone()
    // Preserve the destination so the user lands where they were heading.
    url.pathname = '/login'
    url.search = pathname === '/dashboard' ? '' : `?next=${encodeURIComponent(pathname)}`
    return NextResponse.redirect(url)
  }

  return NextResponse.next()
}

export const config = {
  matcher: ['/dashboard/:path*', '/settings/:path*', '/admin/:path*'],
}
