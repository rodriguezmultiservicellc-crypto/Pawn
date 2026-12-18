'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requireAnyPermission } from '@/lib/supabase/guards'
import { sendInboxReply, type InboxReplyOutcome } from '@/lib/inbox/server'
import { allowedTab, inboxTabOf, inboxTabsFor, replyViaOf } from '@/lib/inbox/text-inbox'

/**
 * Answer a customer's text from the Text inbox (patches/0296). Permission
 * 'customers.text_inbox' (texts) / 'customers.whatsapp' (WhatsApp). Who may be answered is decided on the server from
 * the database at this moment (`replyRule`): a customer who said yes to
 * texts, or a number that wrote to the store within the reply window; never
 * after STOP. The reply is a message_log row (kind inbox_reply).
 */
export async function sendInboxReplyAction(phoneKey: string, body: string, tab?: string): Promise<InboxReplyOutcome> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const { permissions } = await requireAnyPermission(ctx.tenantId, ['customers.text_inbox', 'customers.whatsapp'])
  if (typeof phoneKey !== 'string') return { ok: false, error: 'invalid' }
  // Only a way the person holds: no 'customers.whatsapp' = texts only; no
  // 'customers.text_inbox' = WhatsApp only (refused when its window is closed).
  const tabs = inboxTabsFor(permissions.has('customers.text_inbox'), permissions.has('customers.whatsapp'))
  const t = allowedTab(inboxTabOf(typeof tab === 'string' ? tab : null), tabs)
  const r = await sendInboxReply({ tenantId: ctx.tenantId, phoneKey, body, via: replyViaOf(t) })
  revalidatePath('/messages')
  return r
}
