import 'server-only'

import { createAdminClient } from '@/lib/supabase/admin'
import type { MessageChannel, MessageKind, TextConsent } from '@/types/database-aliases'
import { HOLD_COLUMN, importedLoanHeld, type HoldKind, type HoldTarget } from './holds'

/**
 * What the Messages panel on a pawn ticket / repair ticket / layaway shows
 * (patches/0142): every message about that transaction (message_log), the
 * open stop on automatic messages, and the customer's text consent.
 * Read with the service role — the caller has already checked the role.
 */

export type PanelMessage = {
  id: string
  created_at: string
  kind: MessageKind
  channel: MessageChannel
  status: 'queued' | 'sent' | 'delivered' | 'failed' | 'opted_out'
  to_address: string
  body: string
  error: string | null
}

export type PanelHold = { reason: string | null; held_at: string; held_by: string | null }

export type TextConsentView = {
  value: TextConsent
  at: string | null
  source: string | null
  by: string | null
  hasPhone: boolean
}

export type ConsentEvent = {
  id: string
  consent: TextConsent
  source: string
  note: string | null
  by: string | null
  created_at: string
}

export type MessagesPanelData = {
  target: HoldTarget
  customerId: string
  messages: PanelMessage[]
  hold: PanelHold | null
  /** An imported pawn ticket the shop holds until cutover (patches/0182). */
  importHold: boolean
  consent: TextConsentView
}

const LOG_COLUMN: Record<HoldKind, 'related_loan_id' | 'related_repair_ticket_id' | 'related_layaway_id'> = {
  loan: 'related_loan_id',
  repair: 'related_repair_ticket_id',
  layaway: 'related_layaway_id',
}

/** Newest first; a transaction's history, capped so a page stays light. */
const MESSAGE_LIMIT = 200

async function namesOf(ids: Array<string | null>): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((x): x is string => !!x))]
  const out = new Map<string, string>()
  if (unique.length === 0) return out
  const admin = createAdminClient()
  const { data } = await admin.from('profiles').select('id, full_name, email').in('id', unique)
  for (const p of data ?? []) out.set(p.id, p.full_name || p.email || '')
  return out
}

export async function loadTextConsent(tenantId: string, customerId: string): Promise<TextConsentView> {
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('customers')
    .select('text_consent, text_consent_at, text_consent_source, text_consent_by, phone')
    .eq('id', customerId)
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (error) throw new Error(`customers: ${error.message}`)
  const names = await namesOf([data?.text_consent_by ?? null])
  return {
    value: data?.text_consent ?? 'not_asked',
    at: data?.text_consent_at ?? null,
    source: data?.text_consent_source ?? null,
    by: data?.text_consent_by ? (names.get(data.text_consent_by) ?? null) : null,
    hasPhone: !!data?.phone,
  }
}

export async function loadConsentHistory(tenantId: string, customerId: string): Promise<ConsentEvent[]> {
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('customer_text_consent_events')
    .select('id, consent, source, note, created_by, created_at')
    .eq('tenant_id', tenantId)
    .eq('customer_id', customerId)
    .order('created_at', { ascending: false })
    .limit(50)
  if (error) throw new Error(`customer_text_consent_events: ${error.message}`)
  const names = await namesOf((data ?? []).map((e) => e.created_by))
  return (data ?? []).map((e) => ({
    id: e.id,
    consent: e.consent,
    source: e.source,
    note: e.note,
    by: e.created_by ? (names.get(e.created_by) ?? null) : null,
    created_at: e.created_at,
  }))
}

export async function loadMessagesPanel(
  tenantId: string,
  target: HoldTarget,
  customerId: string,
): Promise<MessagesPanelData> {
  const admin = createAdminClient()
  const [msgs, hold, consent, importHold] = await Promise.all([
    admin
      .from('message_log')
      .select('id, created_at, kind, channel, status, to_address, body_rendered, error_text')
      .eq('tenant_id', tenantId)
      .eq(LOG_COLUMN[target.kind], target.id)
      .order('created_at', { ascending: false })
      .limit(MESSAGE_LIMIT),
    admin
      .from('auto_message_holds')
      .select('reason, held_at, held_by')
      .eq('tenant_id', tenantId)
      .eq(HOLD_COLUMN[target.kind], target.id)
      .is('released_at', null)
      .maybeSingle(),
    loadTextConsent(tenantId, customerId),
    target.kind === 'loan' ? importedLoanHeld(tenantId, target.id) : Promise.resolve(false),
  ])
  if (msgs.error) throw new Error(`message_log: ${msgs.error.message}`)
  if (hold.error) throw new Error(`auto_message_holds: ${hold.error.message}`)
  const names = await namesOf([hold.data?.held_by ?? null])
  return {
    target,
    customerId,
    messages: (msgs.data ?? []).map((m) => ({
      id: m.id,
      created_at: m.created_at,
      kind: m.kind,
      channel: m.channel,
      status: m.status,
      to_address: m.to_address,
      body: m.body_rendered,
      error: m.error_text,
    })),
    hold: hold.data
      ? {
          reason: hold.data.reason,
          held_at: hold.data.held_at,
          held_by: hold.data.held_by ? (names.get(hold.data.held_by) ?? null) : null,
        }
      : null,
    importHold,
    consent,
  }
}
