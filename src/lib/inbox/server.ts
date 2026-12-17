import 'server-only'

/**
 * The text inbox — reads and the reply (patches/0296; rules in ./text-inbox.ts).
 * The table has RLS on with NO policy: service role, called only AFTER the
 * caller's permission check ('customers.text_inbox'). Every query filters the
 * store (rule 8).
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { dispatchInboxReply } from '@/lib/comms/dispatch'
import {
  cleanReply,
  mergeConversation,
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
      unread: r.unread,
      customers: people.get(r.phone_key) ?? [],
    }
  })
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
}

type ThreadState = { fromNumber: string | null; lastInboundAt: string | null; lastOptWord: OptOut | null }

async function threadState(admin: Admin, tenantId: string, key: string): Promise<ThreadState> {
  const [last, opt] = await Promise.all([
    admin
      .from('text_inbox_messages')
      .select('from_number, received_at')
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
  ])
  if (last.error || opt.error) throw new Error(`inbox thread: ${last.error?.message ?? opt.error?.message}`)
  return {
    fromNumber: last.data?.from_number ?? null,
    lastInboundAt: last.data?.received_at ?? null,
    lastOptWord: (opt.data?.opt_word as OptOut | null | undefined) ?? null,
  }
}

/** One conversation: both sides, who it is, and whether it may be answered. A failed read throws. */
export async function loadInboxConversation(tenantId: string, key: string, admin: Admin = createAdminClient()): Promise<InboxConversation> {
  const [incoming, outgoing, people, state] = await Promise.all([
    admin
      .from('text_inbox_messages')
      .select('id, body, received_at, media_count')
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
    (incoming.data ?? []).map((m) => ({ id: m.id, direction: 'in' as const, body: m.body, at: m.received_at, kind: null, status: null, media: m.media_count })),
    (outgoing.data ?? []).map((m) => ({ id: m.id, direction: 'out' as const, body: m.body, at: m.at, kind: m.kind, status: m.status, media: 0 })),
  )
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
        | 'failed'
    }

/**
 * Send a typed reply to a conversation. The rule is decided HERE, from the
 * database, at the moment of sending (`replyRule`) — never from the page.
 */
export async function sendInboxReply(args: { tenantId: string; phoneKey: string; body: unknown }): Promise<InboxReplyOutcome> {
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
