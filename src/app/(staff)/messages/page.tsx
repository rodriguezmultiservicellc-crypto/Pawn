import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { createAdminClient } from '@/lib/supabase/admin'
import { loadInboxConversation, loadInboxThreads, markInboxRead, type InboxConversation, type InboxThread } from '@/lib/inbox/server'
import TextInboxContent from './content'
import { whatsappConnected } from '@/lib/whatsapp/connection-server'

export const dynamic = 'force-dynamic'

/**
 * /messages — the Text inbox (two-way texting, patches/0296): customers'
 * texts to the store's number and the store's replies, one conversation per
 * phone number. Permission 'customers.text_inbox'. The table has no policy:
 * service role after the check, every read filtered to the active store.
 * Opening a conversation marks it read.
 */
export default async function TextInboxPage({ searchParams }: { searchParams: Promise<{ n?: string }> }) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (!ctx.can('customers.text_inbox')) redirect('/dashboard')
  const { n } = await searchParams
  const key = typeof n === 'string' && /^\d{10}$/.test(n) ? n : null

  // settings is readable only by an owner through RLS (rule 53): service role after the check.
  const [{ data: settings }, whatsapp] = await Promise.all([
    createAdminClient().from('settings').select('text_inbox_enabled').eq('tenant_id', ctx.tenantId).maybeSingle(),
    // A connected WhatsApp number brings messages here too (rule 80).
    whatsappConnected(ctx.tenantId),
  ])

  let threads: InboxThread[] | null = null
  let conversation: InboxConversation | null = null
  try {
    if (key) await markInboxRead(ctx.tenantId, key, ctx.userId)
    ;[threads, conversation] = await Promise.all([
      loadInboxThreads(ctx.tenantId),
      key ? loadInboxConversation(ctx.tenantId, key) : Promise.resolve(null),
    ])
  } catch (e) {
    console.error('[messages] read', e instanceof Error ? e.message : e)
  }

  return (
    <TextInboxContent
      enabled={settings?.text_inbox_enabled === true || !!whatsapp}
      isOwner={ctx.tenantRole === 'owner' || ctx.tenantRole === 'chain_admin'}
      threads={threads}
      conversation={conversation}
      openKey={key}
    />
  )
}
