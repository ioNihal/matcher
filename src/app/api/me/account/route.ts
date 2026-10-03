import { jsonOk, route } from '@/lib/api'
import { beginMutation } from '@/lib/http'
import { requireUser } from '@/lib/session'
import { clearSessionCookie } from '@/lib/session'
import { deleteOwnAccount } from '@/lib/account'

export const runtime = 'nodejs'

/**
 * Irreversibly erases the account.
 *
 * Clearing the cookie happens after the transaction commits, so a failure leaves
 * the user signed in and able to retry rather than logged out of an account that
 * still exists.
 *
 * Irreversibility is the reason this is a separate, explicitly confirmed action
 * rather than an option buried in settings. The UI must state plainly that
 * matches are destroyed for both people and cannot be recovered.
 */
export const DELETE = route(async () => {
  await beginMutation()
  const user = await requireUser()

  await deleteOwnAccount(user.id)
  await clearSessionCookie()

  return jsonOk({ ok: true })
})
