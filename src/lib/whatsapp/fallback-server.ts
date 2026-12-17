import 'server-only'

/**
 * A WhatsApp message WhatsApp reported FAILED goes another way, once (rule 80):
 * the webhook claims `whatsapp_sends.fallback_sent_at`, then this sends the
 * same message through dispatchMessage with WhatsApp off — a text on the same
 * number, or, when the store has no texting set up, an email. Every rule of
 * dispatchMessage (consent, holds, templates) applies again.
 */

import { dispatchMessage, type DispatchResult, type WhatsappFallback } from '@/lib/comms/dispatch'

function isFallback(v: unknown): v is WhatsappFallback {
  const f = v as Partial<WhatsappFallback> | null
  return !!f && typeof f.customerId === 'string' && typeof f.kind === 'string' && typeof f.automatic === 'boolean'
}

export async function sendWhatsappFallback(tenantId: string, fallback: unknown): Promise<DispatchResult | null> {
  if (!isFallback(fallback)) return null
  const args = { tenantId, ...fallback, noWhatsapp: true }
  const res = await dispatchMessage(args)
  if (!res.ok && res.reason === 'not_configured' && res.channel === 'sms') {
    return dispatchMessage({ ...args, channelOverride: 'email' })
  }
  return res
}
