import { redirect } from 'next/navigation'
import { getAuthenticatedAdmin } from '@/lib/admin-session'
import { AdminLoginForm } from '@/components/AdminLoginForm'

export default async function AdminLoginPage() {
  const admin = await getAuthenticatedAdmin()
  if (admin) redirect('/admin')

  return (
    <main className="shell flex flex-1 flex-col justify-center py-10">
      <p className="text-xs font-semibold uppercase tracking-[0.22em] text-blush-400">
        Operator access
      </p>
      <h1 className="mt-2 text-4xl">Admin sign in</h1>
      <p className="mt-3 max-w-md text-sm leading-relaxed text-mist">
        This console uses separate administrator credentials. Member phone and PIN accounts cannot sign in here.
      </p>
      <AdminLoginForm />
    </main>
  )
}