import 'server-only'

/**
 * WhatsApp senders (rule 80, patches/0302). The two kinds of message
 * WhatsApp allows:
 *   - sendWhatsappNotice  an APPROVED template (a message the store starts)
 *   - sendWhatsappReply   free text, ONLY inside the 24 hours after the
 *                         customer last wrote (a Text inbox reply)
 * Every message is a message_log row (channel 'whatsapp', provider_id = Meta's
 * wamid) AND a whatsapp_sends row (the webhook finds it by wamid for delivery,
 * failure and the fallback). No authorization and no consent here: callers
 * decide first (dispatchMessage / the inbox's replyRule).
 */

import { createAdminClient } from '@/lib/supabase/admin'
import type { Json } from '@/types/database'
import type { MessageKind } from '@/types/database-aliases'
import { phoneKey } from '@/lib/inbox/text-inbox'
import { KapsoError, sendTemplateMessage, sendTextMessage } from './kapso-client'
import type { WhatsappConnection } from './connection-server'
import { UNREACHABLE_DAYS, WA_UNDELIVERABLE_CODES, sessionOpen } from './rules'

export type WhatsappSendResult =
  | { ok: true; messageLogId: string; providerId: string }
  | { ok: false; messageLogId: string | null; error: string; uncertain?: boolean }

/** WhatsApp said recently that this number cannot receive messages: send a text instead. Never throws. */
export async function whatsappUnreachable(tenantId: string, key: string): Promise<boolean> {
  const since = new Date(Date.now() - UNREACHABLE_DAYS * 86_400_000).toISOString()
  const { data, error } = await createAdminClient()
    .from('whatsapp_sends')
    .select('error_code')
    .eq('tenant_id', tenantId)
    .eq('phone_key', key)
    .gte('created_at', since)
    .not('error_code', 'is', null)
    .limit(20)
  if (error) {
    console.error('[whatsapp] reachability read', error.message)
    return false
  }
  return (data ?? []).some((r) => r.error_code != null && WA_UNDELIVERABLE_CODES.has(r.error_code))
}

/** When this number last wrote to the store on WhatsApp (ISO), or null. A failed read THROWS. */
export async function lastWhatsappInbound(tenantId: string, key: string): Promise<string | null> {
  const { data, error } = await createAdminClient()
    .from('text_inbox_messages')
    .select('received_at')
    .eq('tenant_id', tenantId)
    .eq('phone_key', key)
    .eq('channel', 'whatsapp')
    .order('received_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw new Error(`whatsapp session: ${error.message}`)
  return data?.received_at ?? null
}

type LogTarget = {
  conn: WhatsappConnection
  /** WhatsApp address (digits, no '+'). */
  to: string
  body: string
  kind: MessageKind
  customerId: string | null
  related?: { loanId?: string | null; repairTicketId?: string | null; layawayId?: string | null; onlineOrderId?: string | null }
  templateName: string | null
  /** dispatchMessage's arguments to send it another way if WhatsApp reports it failed. */
  fallback: Record<string, unknown> | null
}

async function record(t: LogTarget, send: () => Promise<string>): Promise<WhatsappSendResult> {
  const admin = createAdminClient()
  const key = phoneKey(t.to)
  const { data: log, error: logErr } = await admin
    .from('message_log')
    .insert({
      tenant_id: t.conn.tenantId,
      customer_id: t.customerId,
      related_loan_id: t.related?.loanId ?? null,
      related_repair_ticket_id: t.related?.repairTicketId ?? null,
      related_layaway_id: t.related?.layawayId ?? null,
      related_online_order_id: t.related?.onlineOrderId ?? null,
      kind: t.kind,
      channel: 'whatsapp',
      status: 'queued',
      to_address: `+${t.to}`,
      body_rendered: t.body,
    })
    .select('id')
    .single()
  if (logErr || !log?.id || !key) {
    console.error('[whatsapp] message_log insert', logErr?.message ?? 'bad number')
    return { ok: false, messageLogId: null, error: logErr?.message ?? 'bad number' }
  }

  let wamid: string
  try {
    wamid = await send()
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'WhatsApp send failed'
    const uncertain = e instanceof KapsoError && e.uncertain
    await admin.from('message_log').update({ status: 'failed', error_text: msg.slice(0, 1000) }).eq('id', log.id)
    return { ok: false, messageLogId: log.id, error: msg, ...(uncertain ? { uncertain: true } : {}) }
  }

  const now = new Date().toISOString()
  const [{ error: upErr }, { error: sendErr }] = await Promise.all([
    admin.from('message_log').update({ status: 'sent', provider_id: wamid, sent_at: now }).eq('id', log.id),
    admin.from('whatsapp_sends').insert({
      tenant_id: t.conn.tenantId,
      wamid,
      message_log_id: log.id,
      phone_key: key,
      template_name: t.templateName,
      fallback: (t.fallback ?? null) as Json,
    }),
  ])
  if (upErr) console.error('[whatsapp] message_log sent', upErr.message)
  if (sendErr) console.error('[whatsapp] whatsapp_sends insert', sendErr.message)
  return { ok: true, messageLogId: log.id, providerId: wamid }
}

/** An approved template. `body` = the words as the customer reads them (renderNotice). */
export async function sendWhatsappNotice(args: {
  conn: WhatsappConnection
  to: string
  template: { name: string; language: string }
  params: Record<string, string>
  body: string
  kind: MessageKind
  customerId: string | null
  related?: LogTarget['related']
  fallback: Record<string, unknown> | null
}): Promise<WhatsappSendResult> {
  const phoneNumberId = args.conn.phoneNumberId
  if (!phoneNumberId) return { ok: false, messageLogId: null, error: 'WhatsApp is not connected' }
  return record(
    {
      conn: args.conn,
      to: args.to,
      body: args.body,
      kind: args.kind,
      customerId: args.customerId,
      related: args.related,
      templateName: args.template.name,
      fallback: args.fallback,
    },
    () => sendTemplateMessage(phoneNumberId, args.to, { ...args.template, params: args.params }),
  )
}

/**
 * Free text typed in the Text inbox, to a number that wrote on WhatsApp in the
 * last 24 hours (`sessionOpen`, checked again here). Kind 'inbox_reply'.
 */
export async function sendWhatsappReply(args: {
  conn: WhatsappConnection
  to: string
  body: string
  customerId: string | null
}): Promise<WhatsappSendResult | { ok: false; messageLogId: null; error: 'session_closed' }> {
  const phoneNumberId = args.conn.phoneNumberId
  const key = phoneKey(args.to)
  if (!phoneNumberId || !key) return { ok: false, messageLogId: null, error: 'WhatsApp is not connected' }
  if (!sessionOpen(await lastWhatsappInbound(args.conn.tenantId, key), new Date().toISOString())) {
    return { ok: false, messageLogId: null, error: 'session_closed' }
  }
  return record(
    {
      conn: args.conn,
      to: args.to,
      body: args.body,
      kind: 'inbox_reply',
      customerId: args.customerId,
      templateName: null,
      fallback: null,
    },
    () => sendTextMessage(phoneNumberId, args.to, args.body),
  )
}
