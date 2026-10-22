import { NextResponse, type NextRequest } from 'next/server'

/**
 * Coarse routing between the three page tiers.
 *
 *   public   /, /login, /register, /forgot-pin, /terms, /privacy
 *   member   /dashboard, /settings
 *   operator /admin
 *
 * This file checks only whether a session cookie is *present*. That is enough to keep
 * the wrong chrome out of the wrong place, and nothing more. It is explicitly NOT the
 * security boundary:
 *
 *  - the cookie value is never verified here, only counted
 *  - a forged or expired cookie sails through and is rejected by the server layout,
 *    which verifies the separate admin-session token against the database
 *
 * The real access control is therefore in two places, both server-side and both
 * verifying the session rather than its presence: the layout, and `requireAdmin()` on
 * every `/api/admin/*` handler. This layer is the optimisation that stops an
 * unauthenticated visitor downloading a shell they will immediately be bounced from.
 *
 * Note what this file deliberately does NOT do: redirect a visitor who *has* a cookie
 * away from /login. Presence is not validity, and a stale or forged cookie would ping
 * pong between here and the protected layout forever. The reverse redirect lives in the
 * auth-only route group, which verifies the session before acting on it.
 */
const SESSION_COOKIE = 'fmc_session'
const ADMIN_SESSION_COOKIE = 'fmc_admin_session'

/** Tiers a visitor cannot enter without a session. */
const MEMBER_ONLY = ['/dashboard', '/settings']
const OPERATOR_ONLY = ['/admin']

function matches(pathname: string, prefixes: string[]): boolean {
  return prefixes.some((path) => pathname === path || pathname.startsWith(`${path}/`))
}

export function proxy(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl
  const hasSessionCookie = Boolean(request.cookies.get(SESSION_COOKIE)?.value)
  const hasAdminSessionCookie = Boolean(request.cookies.get(ADMIN_SESSION_COOKIE)?.value)

  if (pathname === '/admin/login') return NextResponse.next()

  if (!hasSessionCookie && matches(pathname, MEMBER_ONLY)) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    // Preserve where they were heading, but only for the member tier. An operator
    // URL carries no extra information, and round-tripping it through the login page
    // would just bounce them somewhere their cookie cannot yet reach.
    url.search = `?next=${encodeURIComponent(pathname)}`
    return NextResponse.redirect(url)
  }

  if (!hasAdminSessionCookie && matches(pathname, OPERATOR_ONLY)) {
    const url = request.nextUrl.clone()
    url.pathname = '/admin/login'
    url.search = ''
    return NextResponse.redirect(url)
  }

  return NextResponse.next()
}

export const config = {
  matcher: ['/dashboard/:path*', '/settings/:path*', '/admin/:path*'],
}
