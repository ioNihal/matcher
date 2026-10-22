import type { ReactNode } from 'react'
import { SiteHeader } from '@/components/SiteHeader'
import { SiteFooter } from '@/components/SiteFooter'

/**
 * Signed-out pages: landing, auth, and the legal documents.
 *
 * Rendered identically whether or not the visitor has a session, so there is no flash of
 * the wrong chrome. Whether they are *allowed* to be here is decided in `proxy.ts`, and
 * whether they are allowed to see anything is decided in the API — this layer is
 * presentation only.
 */
export default function PublicLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <div className="flex-1">{children}</div>
      <SiteFooter />
    </div>
  )
}
