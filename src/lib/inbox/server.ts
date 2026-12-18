import 'server-only'

/**
 * The text inbox — reads and the reply (patches/0296; rules in ./text-inbox.ts).
 * The table has RLS on with NO policy: service role, called only AFTER the
 * caller's permission check ('customers.text_inbox'). Every query filters the
 * store (rule 8).
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { dispatchInboxReply } from '@/lib/comms/dispatch'
import { whatsappConnected, type WhatsappConnection } from '@/lib/whatsapp/connection-server'
import { sendWhatsappReply } from '@/lib/whatsapp/send-server'
import { sessionOpen, whatsappAddress } from '@/lib/whatsapp/rules'
import {
  cleanReply,
  mergeConversation,
  replyChannel,
  replyRule,
  sendableNumber,
  type InboxLine,
  type OptOut,
  type ReplyVerdict,
} from './text-inbox'

type Admin = ReturnType<typeof createAdminClient>

export type InboxCustomer = { id: string; name: string; consent: string; language: string }

export type InboxThread = {
  phoneKey: string
  fromNumber: string
  lastAt: string
  lastBody: string
  lastDirection: 'in' | 'out'
  /** The channel of that last line (rule 80). */
  lastChannel: 'sms' | 'whatsapp'
  unread: number
  customers: InboxCustomer[]
}

async function customersByKey(admin: Admin, tenantId: string, keys: string[]): Promise<Map<string, InboxCustomer[]>> {
  const out = new Map<string, InboxCustomer[]>()
  if (keys.length === 0) return out
  const { data, error } = await admin.rpc('text_inbox_customers', { p_tenant: tenantId, p_keys: keys })
  if (error) throw new Error(`inbox customers: ${error.message}`)
  for (const r of data ?? []) {
    const list = out.get(r.phone_key) ?? []
    if (!list.some((c) => c.id === r.customer_id)) {
      list.push({
        id: r.customer_id,
        name: `${r.first_name ?? ''} ${r.last_name ?? ''}`.trim(),
        consent: r.text_consent,
        language: r.language,
      })
    }
    out.set(r.phone_key, list)
  }
  return out
}

/** The store's conversations, newest first. A failed read throws. */
export async function loadInboxThreads(tenantId: string, admin: Admin = createAdminClient()): Promise<InboxThread[]> {
  const { data, error } = await admin.rpc('text_inbox_threads', { p_tenant: tenantId, p_limit: 200 })
  if (error) throw new Error(`inbox threads: ${error.message}`)
  const rows = data ?? []
  const people = await customersByKey(admin, tenantId, rows.map((r) => r.phone_key))
  return rows.map((r) => {
    const outNewer = !!r.last_outbound_at && r.last_outbound_at > r.last_inbound_at
    return {
      phoneKey: r.phone_key,
      fromNumber: r.from_number,
      lastAt: outNewer ? r.last_outbound_at : r.last_inbound_at,
      lastBody: (outNewer ? r.last_outbound_body : r.last_inbound_body) ?? '',
      lastDirection: outNewer ? 'out' : 'in',
      lastChannel: (outNewer ? r.last_outbound_channel : r.last_inbound_channel) === 'whatsapp' ? 'whatsapp' : 'sms',
      unread: r.unread,
      customers: people.get(r.phone_key) ?? [],
    }
  })
}

/** Which channels each conversation's person wrote on (the tabs, patches/0308). A failed read throws. */
export async function loadThreadChannels(tenantId: string, keys: string[], admin: Admin = createAdminClient()): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>()
  if (keys.length === 0) return out
  const { data, error } = await admin.rpc('text_inbox_thread_channels', { p_tenant: tenantId, p_keys: keys })
  if (error) throw new Error(`inbox channels: ${error.message}`)
  for (const r of data ?? []) {
    const set = out.get(r.phone_key) ?? new Set<string>()
    set.add(r.channel)
    out.set(r.phone_key, set)
  }
  return out
}

/** Unread incoming texts of the store (the menu dot). Never throws: 0 when it cannot be read. */
export async function countUnreadTexts(tenantId: string): Promise<number> {
  const { count, error } = await createAdminClient()
    .from('text_inbox_messages')
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', tenantId)
    .is('read_at', null)
  if (error) {
    console.error('[inbox] unread count', error.message)
    return 0
  }
  return count ?? 0
}

export type InboxConversation = {
  phoneKey: string
  fromNumber: string | null
  customers: InboxCustomer[]
  lines: InboxLine[]
  /** May the shop text this number now, and why not. */
  reply: ReplyVerdict
  /** How an answer goes out now: WhatsApp inside its 24-hour window, else a text (rule 80). */
  replyOn: 'sms' | 'whatsapp'
}

type ThreadState = {
  fromNumber: string | null
  lastInboundAt: string | null
  lastOptWord: OptOut | null
  lastChannel: 'sms' | 'whatsapp' | null
  /** When the number last wrote on WhatsApp (its 24-hour window). */
  lastWhatsappAt: string | null
}

async function threadState(admin: Admin, tenantId: string, key: string): Promise<ThreadState> {
  const [last, opt, wa] = await Promise.all([
    admin
      .from('text_inbox_messages')
      .select('from_number, received_at, channel')
      .eq('tenant_id', tenantId)
      .eq('phone_key', key)
      .order('received_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    admin
      .from('text_inbox_messages')
      .select('opt_word')
      .eq('tenant_id', tenantId)
      .eq('phone_key', key)
      .in('opt_word', ['STOP', 'START'])
      .order('received_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    admin
      .from('text_inbox_messages')
      .select('received_at')
      .eq('tenant_id', tenantId)
      .eq('phone_key', key)
      .eq('channel', 'whatsapp')
      .order('received_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ])
  if (last.error || opt.error || wa.error) {
    throw new Error(`inbox thread: ${last.error?.message ?? opt.error?.message ?? wa.error?.message}`)
  }
  return {
    fromNumber: last.data?.from_number ?? null,
    lastInboundAt: last.data?.received_at ?? null,
    lastOptWord: (opt.data?.opt_word as OptOut | null | undefined) ?? null,
    lastChannel: last.data ? (last.data.channel === 'whatsapp' ? 'whatsapp' : 'sms') : null,
    lastWhatsappAt: wa.data?.received_at ?? null,
  }
}

/** How a reply to this conversation goes out now (rule 80). */
async function replyChannelOf(tenantId: string, state: ThreadState): Promise<{ channel: 'sms' | 'whatsapp'; conn: WhatsappConnection | null }> {
  if (state.lastChannel !== 'whatsapp') return { channel: 'sms', conn: null }
  const conn = await whatsappConnected(tenantId)
  const channel = replyChannel({
    lastInboundChannel: state.lastChannel,
    whatsappConnected: !!conn,
    whatsappSessionOpen: sessionOpen(state.lastWhatsappAt, new Date().toISOString()),
  })
  return { channel, conn }
}

/** One conversation: both sides, who it is, and whether it may be answered. A failed read throws. */
export async function loadInboxConversation(tenantId: string, key: string, admin: Admin = createAdminClient()): Promise<InboxConversation> {
  const [incoming, outgoing, people, state] = await Promise.all([
    admin
      .from('text_inbox_messages')
      .select('id, body, received_at, media_count, channel')
      .eq('tenant_id', tenantId)
      .eq('phone_key', key)
      .order('received_at', { ascending: false })
      .limit(200),
    admin.rpc('text_inbox_outgoing', { p_tenant: tenantId, p_key: key, p_limit: 200 }),
    customersByKey(admin, tenantId, [key]),
    threadState(admin, tenantId, key),
  ])
  if (incoming.error || outgoing.error) throw new Error(`inbox conversation: ${incoming.error?.message ?? outgoing.error?.message}`)
  const customers = people.get(key) ?? []
  const lines = mergeConversation(
    (incoming.data ?? []).map((m) => ({
      id: m.id,
      direction: 'in' as const,
      body: m.body,
      at: m.received_at,
      kind: null,
      status: null,
      media: m.media_count,
      channel: m.channel === 'whatsapp' ? ('whatsapp' as const) : ('sms' as const),
    })),
    (outgoing.data ?? []).map((m) => ({
      id: m.id,
      direction: 'out' as const,
      body: m.body,
      at: m.at,
      kind: m.kind,
      status: m.status,
      media: 0,
      channel: m.channel === 'whatsapp' ? ('whatsapp' as const) : ('sms' as const),
    })),
  )
  const { channel: replyOn } = await replyChannelOf(tenantId, state)
  return {
    phoneKey: key,
    fromNumber: state.fromNumber,
    customers,
    lines,
    reply: replyRule({
      consents: customers.map((c) => c.consent),
      lastOptWord: state.lastOptWord,
      lastInboundAt: state.lastInboundAt,
      now: new Date().toISOString(),
    }),
    replyOn,
  }
}

/** Everything of this conversation is read by this person now. */
export async function markInboxRead(tenantId: string, key: string, userId: string): Promise<void> {
  const { error } = await createAdminClient()
    .from('text_inbox_messages')
    .update({ read_at: new Date().toISOString(), read_by: userId })
    .eq('tenant_id', tenantId)
    .eq('phone_key', key)
    .is('read_at', null)
  if (error) console.error('[inbox] mark read', error.message)
}

export type InboxReplyOutcome =
  | { ok: true }
  | {
      ok: false
      error:
        | 'invalid'
        | 'said_stop'
        | 'consent_no'
        | 'window_closed'
        | 'never_wrote'
        | 'no_number'
        | 'opted_out'
        | 'not_configured'
        | 'send_unknown'
        | 'whatsapp_closed'
        | 'failed'
    }

/**
 * Send a typed reply to a conversation. The rule is decided HERE, from the
 * database, at the moment of sending (`replyRule`) — never from the page.
 */
export async function sendInboxReply(args: {
  tenantId: string
  phoneKey: string
  body: unknown
  /**
   * The tab it was typed in: 'sms' = always a text; 'whatsapp' = only on
   * WhatsApp (refused `whatsapp_closed` outside the 24-hour window, never a
   * text instead); 'auto' (All) = WhatsApp inside the window, else a text.
   */
  via?: 'auto' | 'sms' | 'whatsapp'
}): Promise<InboxReplyOutcome> {
  const want = args.via ?? 'auto'
  const body = cleanReply(args.body)
  if (!body || !/^\d{10}$/.test(args.phoneKey)) return { ok: false, error: 'invalid' }
  const admin = createAdminClient()
  let customers: InboxCustomer[]
  let state: ThreadState
  try {
    ;[customers, state] = await Promise.all([
      customersByKey(admin, args.tenantId, [args.phoneKey]).then((m) => m.get(args.phoneKey) ?? []),
      threadState(admin, args.tenantId, args.phoneKey),
    ])
  } catch (e) {
    console.error('[inbox] reply read', e instanceof Error ? e.message : e)
    return { ok: false, error: 'failed' }
  }
  const verdict = replyRule({
    consents: customers.map((c) => c.consent),
    lastOptWord: state.lastOptWord,
    lastInboundAt: state.lastInboundAt,
    now: new Date().toISOString(),
  })
  if (!verdict.ok) return { ok: false, error: verdict.reason }
  const to = sendableNumber(state.fromNumber, args.phoneKey)
  if (!to) return { ok: false, error: 'no_number' }

  const one = customers.length === 1 ? customers[0] : null

  // The person wrote on WhatsApp and its 24-hour window is open: answer there (rule 80).
  const via = want === 'sms' ? { channel: 'sms' as const, conn: null } : await replyChannelOf(args.tenantId, state)
  if (want === 'whatsapp' && !(via.channel === 'whatsapp' && via.conn)) return { ok: false, error: 'whatsapp_closed' }
  if (via.channel === 'whatsapp' && via.conn) {
    const wa = await sendWhatsappReply({ conn: via.conn, to: whatsappAddress(to), body, customerId: one?.id ?? null })
    if (wa.ok) return { ok: true }
    if ('uncertain' in wa && wa.uncertain) return { ok: false, error: 'send_unknown' }
    if (wa.error !== 'session_closed') return { ok: false, error: 'failed' }
    // The window closed while they typed: in the WhatsApp tab it is NOT sent
    // as a text; elsewhere it goes as a text (replyRule already allowed one).
    if (want === 'whatsapp') return { ok: false, error: 'whatsapp_closed' }
  }

  const sent = await dispatchInboxReply({
    tenantId: args.tenantId,
    to,
    body,
    customerId: one?.id ?? null,
    language: one?.language === 'es' ? 'es' : 'en',
    footer: verdict.footer,
  })
  if (sent.ok) return { ok: true }
  if (sent.reason === 'opted_out') return { ok: false, error: 'opted_out' }
  if (sent.reason === 'not_configured') return { ok: false, error: 'not_configured' }
  if (sent.reason === 'unknown') return { ok: false, error: 'send_unknown' }
  return { ok: false, error: 'failed' }
}
