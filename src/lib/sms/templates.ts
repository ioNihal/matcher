import 'server-only'
import { env } from '@/lib/env'

export const MATCH_NOTIFICATION_TEMPLATE = 'match_notification'

/**
 * Copy is centralised so the transactional template on MSG91 and the mock
 * provider can never drift apart. MSG91 transactional templates reference
 * these bodies via variables configured in the dashboard.
 */
export function matchNotificationBody(): string {
  return `You got a match on Find My Crush! Check your dashboard at findmycrush.in`
}

export function otpBody(code: string, minutes: number): string {
  return `${code} is your Find My Crush verification code. It expires in ${minutes} minutes. Do not share it with anyone.`
}

export function isProductionSenderConfigured(): boolean {
  return env.SMS_PROVIDER === 'msg91' && Boolean(env.MSG91_SMS_TEMPLATE_ID)
}