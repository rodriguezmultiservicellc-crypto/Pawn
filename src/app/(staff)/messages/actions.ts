'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { sendInboxReply, type InboxReplyOutcome } from '@/lib/inbox/server'
import { inboxTabOf } from '@/lib/inbox/text-inbox'

/**
 * Answer a customer's text from the Text inbox (patches/0296). Permission
 * 'customers.text_inbox'. Who may be answered is decided on the server from
 * the database at this moment (`replyRule`): a customer who said yes to
 * texts, or a number that wrote to the store within the reply window; never
 * after STOP. The reply is a message_log row (kind inbox_reply).
 */
export async function sendInboxReplyAction(phoneKey: string, body: string, tab?: string): Promise<InboxReplyOutcome> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  await requirePermission(ctx.tenantId, 'customers.text_inbox')
  if (typeof phoneKey !== 'string') return { ok: false, error: 'invalid' }
  const t = inboxTabOf(typeof tab === 'string' ? tab : null)
  const r = await sendInboxReply({ tenantId: ctx.tenantId, phoneKey, body, via: t === 'all' ? 'auto' : t })
  revalidatePath('/messages')
  return r
}
