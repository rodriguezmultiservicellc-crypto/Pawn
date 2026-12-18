import 'server-only'

/**
 * What Retell asks Sol DURING a call (patches/0320): the transfer number for
 * this moment (inbound webhook) and a repair's status (the agent's
 * repair_status function). Both answer only for the store whose AI number /
 * agent made the request, with voice answering on, after the caller checked
 * Retell's signature (verifyRetellRequest). Service role, filtered to the
 * store; read only.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { verifyRetellSignature } from './retell'
import { retellApiKey, retellWebhookKey } from './calls-server'
import { defaultTransfer, readTransferSchedule, transferNumberAt } from './transfer-schedule'
import { readVoiceProfile } from './agent-profile'
import { lookupsOf } from './prompt'
import { LOOKUP_OFF, phoneDigits10, pickRepair, repairAnswer, repairNumberKeys, type RepairAnswer, type RepairForAnswer } from './repair-answer'
import {
  callerSummary,
  layawayByNameAnswer,
  layawayByNumberAnswer,
  layawayNumberKeys,
  searchableName,
  type CallerLayaway,
  type CallerRepair,
  type CallerSummary,
  type LayawayAnswer,
} from './caller-lookup'

/**
 * Retell's signature, with the webhook-badge key or the editing key (Retell's
 * docs name "the API key" for function calls and "the webhook-badge key" for
 * webhooks; both are RMS's secrets, so either one proves it is Retell).
 */
export function verifyRetellRequest(raw: string, signature: string, nowMs: number): 'ok' | 'no_key' | 'no_signature' | 'signature_mismatch' {
  const keys = [...new Set([retellWebhookKey(), retellApiKey()].filter((k): k is string => !!k))]
  if (!keys.length) return 'no_key'
  if (!signature) return 'no_signature'
  return keys.some((k) => verifyRetellSignature(raw, k, signature, nowMs)) ? 'ok' : 'signature_mismatch'
}

type StoreVoice = {
  has_voice_answering: boolean
  retell_agent_id: string | null
  retell_number: string | null
  retell_transfer_number: string | null
  retell_transfer_schedule: unknown
  phone: string | null
  timezone: string
  has_repair: boolean
  has_retail: boolean
  retell_profile: unknown
}

async function storeVoice(tenantId: string): Promise<StoreVoice | null> {
  const { data, error } = await createAdminClient()
    .from('tenants')
    .select(
      'has_voice_answering, retell_agent_id, retell_number, retell_transfer_number, retell_transfer_schedule, phone, timezone, has_repair, has_retail, retell_profile',
    )
    .eq('id', tenantId)
    .maybeSingle()
  if (error) throw new Error(`tenant read: ${error.message}`)
  return data
}

/**
 * The dynamic variables for a call that is ringing the store's AI number, or
 * null when the call is not this store's (wrong number, voice off). Throws on a
 * failed read (Retell then uses the agent's defaults).
 */
export async function inboundCallVariables(tenantId: string, toNumber: string | null, nowMs: number): Promise<Record<string, string> | null> {
  const t = await storeVoice(tenantId)
  if (!t || !t.has_voice_answering || !t.retell_number || toNumber !== t.retell_number) return null
  const n = transferNumberAt(readTransferSchedule(t.retell_transfer_schedule), defaultTransfer(t), nowMs, t.timezone)
  return n ? { transfer_number: n } : {}
}

/** The store's repair matching a spoken number, as the agent may tell it. 'not_this_store' = the agent is not this store's. */
export async function repairStatusForCall(
  tenantId: string,
  agentId: string | null,
  spoken: unknown,
  callerNumber: string | null,
): Promise<RepairAnswer | typeof LOOKUP_OFF | 'not_this_store'> {
  const t = await storeVoice(tenantId)
  if (!t || !t.has_voice_answering || !t.retell_agent_id || t.retell_agent_id !== agentId) return 'not_this_store'
  const profile = readVoiceProfile(t.retell_profile)
  if (!lookupsOf({ hasRepair: t.has_repair, hasRetail: t.has_retail }, profile).repairs)
    return LOOKUP_OFF
  const keys = repairNumberKeys(spoken)
  if (!keys) return repairAnswer('none', false)
  const admin = createAdminClient()
  const cols = 'id, status, created_at, item_description, title, balance_due, customer_id'
  const [byEnvelope, byTicket] = await Promise.all([
    admin.from('repair_tickets').select(cols).eq('tenant_id', tenantId).is('deleted_at', null).in('tracking_number', keys.envelopes).limit(20),
    keys.ticket
      ? admin.from('repair_tickets').select(cols).eq('tenant_id', tenantId).is('deleted_at', null).eq('ticket_number', keys.ticket).limit(1)
      : Promise.resolve({ data: [] as RepairForAnswer[], error: null }),
  ])
  if (byEnvelope.error) throw new Error(`repair read: ${byEnvelope.error.message}`)
  if (byTicket.error) throw new Error(`repair read: ${byTicket.error.message}`)
  // An envelope number wins over a ticket number that happens to match the same digits.
  const rows = byEnvelope.data?.length ? byEnvelope.data : (byTicket.data ?? [])
  const picked = pickRepair(rows as RepairForAnswer[])
  if (typeof picked === 'string') return repairAnswer(picked, false)
  return repairAnswer(picked, await callerIsCustomer(tenantId, picked.customer_id, callerNumber), profile.lookups.repairBalance)
}

/** The caller's phone is on the repair's customer (or the customer it was merged into). A failed read = not the customer. */
async function callerIsCustomer(tenantId: string, customerId: string, callerNumber: string | null): Promise<boolean> {
  const caller = phoneDigits10(callerNumber)
  if (!caller) return false
  const admin = createAdminClient()
  let id: string | null = customerId
  for (let hop = 0; id && hop < 3; hop++) {
    const res: {
      data: {
        phone: string | null
        phone_alt: string | null
        merged_into_id: string | null
      } | null
      error: unknown
    } = await admin.from('customers').select('phone, phone_alt, merged_into_id').eq('tenant_id', tenantId).eq('id', id).maybeSingle()
    const { data, error } = res
    if (error || !data) return false
    if (phoneDigits10(data.phone) === caller || phoneDigits10(data.phone_alt) === caller) return true
    id = data.merged_into_id
  }
  return false
}

// ── Layaways and "my open things" (patches/0322) ──────────────────────────
// Pawn tickets are private (Eddy): nothing here ever reads a loan.

const LAYAWAY_COLS = 'id, status, balance_remaining, first_payment_due, layaway_number, tracking_number'

/** The store when the agent is its own (voice on), with its answers and live lookups; else null. */
async function storeForAgent(tenantId: string, agentId: string | null) {
  const t = await storeVoice(tenantId)
  if (!t || !t.has_voice_answering || !t.retell_agent_id || t.retell_agent_id !== agentId) return null
  const profile = readVoiceProfile(t.retell_profile)
  return {
    profile,
    look: lookupsOf({ hasRepair: t.has_repair, hasRetail: t.has_retail }, profile),
  }
}

/** A layaway's balance, only while it is open — by its number, else by the full name on it. */
export async function layawayStatusForCall(
  tenantId: string,
  agentId: string | null,
  spokenNumber: unknown,
  spokenName: unknown,
): Promise<LayawayAnswer | typeof LOOKUP_OFF | 'not_this_store'> {
  const store = await storeForAgent(tenantId, agentId)
  if (!store) return 'not_this_store'
  if (!store.look.layaways) return LOOKUP_OFF
  const admin = createAdminClient()
  const keys = layawayNumberKeys(spokenNumber)
  if (keys) {
    const [byEnvelope, byNumber] = await Promise.all([
      admin.from('layaways').select(LAYAWAY_COLS).eq('tenant_id', tenantId).is('deleted_at', null).in('tracking_number', keys.envelopes).limit(20),
      keys.layaway
        ? admin.from('layaways').select(LAYAWAY_COLS).eq('tenant_id', tenantId).is('deleted_at', null).eq('layaway_number', keys.layaway).limit(1)
        : Promise.resolve({ data: [] as CallerLayaway[], error: null }),
    ])
    if (byEnvelope.error) throw new Error(`layaway read: ${byEnvelope.error.message}`)
    if (byNumber.error) throw new Error(`layaway read: ${byNumber.error.message}`)
    const byId = new Map<string, CallerLayaway>()
    for (const r of [...(byEnvelope.data ?? []), ...(byNumber.data ?? [])] as CallerLayaway[]) byId.set(r.id, r)
    const answer = layawayByNumberAnswer([...byId.values()])
    if (answer.status !== 'not_open' || !searchableName(spokenName)) return answer
  }
  const name = searchableName(spokenName)
  if (!name) return layawayByNumberAnswer([])
  const ids = await admin.rpc('voice_customers_by_name', {
    p_tenant: tenantId,
    p_name: name,
  })
  if (ids.error) throw new Error(`name read: ${ids.error.message}`)
  const customerIds = (ids.data ?? []) as unknown as string[]
  if (!customerIds.length) return layawayByNameAnswer([])
  const { data, error } = await admin
    .from('layaways')
    .select(LAYAWAY_COLS)
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .in('customer_id', customerIds)
    .limit(50)
  if (error) throw new Error(`layaway read: ${error.message}`)
  return layawayByNameAnswer((data ?? []) as CallerLayaway[])
}

/** The caller's own open repairs and open layaways, by the phone the call comes from. */
export async function callerLookupForCall(
  tenantId: string,
  agentId: string | null,
  callerNumber: string | null,
): Promise<CallerSummary | typeof LOOKUP_OFF | 'not_this_store'> {
  const store = await storeForAgent(tenantId, agentId)
  if (!store) return 'not_this_store'
  if (!store.look.callerItems) return LOOKUP_OFF
  const key = phoneDigits10(callerNumber)
  if (!key) return callerSummary(0, [], [])
  const admin = createAdminClient()
  const ids = await admin.rpc('voice_customers_by_phone', {
    p_tenant: tenantId,
    p_phone_key: key,
  })
  if (ids.error) throw new Error(`phone read: ${ids.error.message}`)
  const customerIds = (ids.data ?? []) as unknown as string[]
  if (!customerIds.length) return callerSummary(0, [], [])
  const noRows = Promise.resolve({ data: [] as never[], error: null })
  const [repairs, layaways] = await Promise.all([
    !store.look.repairs
      ? noRows
      : admin
          .from('repair_tickets')
          .select('ticket_number, tracking_number, status, item_description, title, balance_due')
          .eq('tenant_id', tenantId)
          .is('deleted_at', null)
          .in('customer_id', customerIds)
          .not('status', 'in', '(picked_up,abandoned,voided)')
          .order('created_at', { ascending: false })
          .limit(20),
    !store.look.layaways
      ? noRows
      : admin
          .from('layaways')
          .select(LAYAWAY_COLS)
          .eq('tenant_id', tenantId)
          .is('deleted_at', null)
          .in('customer_id', customerIds)
          .eq('status', 'active')
          .limit(20),
  ])
  if (repairs.error) throw new Error(`repair read: ${repairs.error.message}`)
  if (layaways.error) throw new Error(`layaway read: ${layaways.error.message}`)
  return callerSummary(customerIds.length, (repairs.data ?? []) as CallerRepair[], (layaways.data ?? []) as CallerLayaway[], {
    repairBalance: store.profile.lookups.repairBalance,
  })
}
