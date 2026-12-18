import { redirect } from 'next/navigation'

/**
 * Messaging > WhatsApp (Eddy, 2026-12-18): the inbox on its WhatsApp tab. A
 * menu link of its own so a role can see it or not (Settings > Roles); the
 * inbox page checks 'customers.whatsapp' itself.
 */
export default function WhatsappInboxPage() {
  redirect('/messages?c=whatsapp')
}
