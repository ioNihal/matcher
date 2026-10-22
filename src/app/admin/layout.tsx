import type { ReactNode } from 'react'
import { redirect } from 'next/navigation'
import { getAuthenticatedAdmin } from '@/lib/admin-session'
import { AdminHeader } from '@/components/AdminHeader'
import { SiteFooter } from '@/components/SiteFooter'

/**
 * The operator area.
 *
 * Kept out of `(app)` deliberately. `/admin` is the only place in the product that shows
 * full phone numbers and one-sided crushes, so it gets its own boundary rather than a
 * conditional inside the member layout — a mistake that adds an admin page to the wrong
 * group is then a compile-time surprise rather than a silent data leak.
 *
 * The API under `/api/admin/*` independently calls `requireAdmin()`. Both layers are
 * kept: this one stops the page rendering, the other stops the data leaving.
 */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const admin = await getAuthenticatedAdmin()

  if (!admin) redirect('/admin/login')

  return (
    <div className="flex min-h-dvh flex-col">
      <AdminHeader email={admin.email} />
      <div className="flex-1">{children}</div>
      <SiteFooter />
    </div>
  )
}
