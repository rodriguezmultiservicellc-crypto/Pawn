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
import { phoneDigits10, pickRepair, repairAnswer, repairNumberKeys, type RepairAnswer, type RepairForAnswer } from './repair-answer'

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
}

async function storeVoice(tenantId: string): Promise<StoreVoice | null> {
  const { data, error } = await createAdminClient()
    .from('tenants')
    .select('has_voice_answering, retell_agent_id, retell_number, retell_transfer_number, retell_transfer_schedule, phone, timezone')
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
): Promise<RepairAnswer | 'not_this_store'> {
  const t = await storeVoice(tenantId)
  if (!t || !t.has_voice_answering || !t.retell_agent_id || t.retell_agent_id !== agentId) return 'not_this_store'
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
  return repairAnswer(picked, await callerIsCustomer(tenantId, picked.customer_id, callerNumber))
}

/** The caller's phone is on the repair's customer (or the customer it was merged into). A failed read = not the customer. */
async function callerIsCustomer(tenantId: string, customerId: string, callerNumber: string | null): Promise<boolean> {
  const caller = phoneDigits10(callerNumber)
  if (!caller) return false
  const admin = createAdminClient()
  let id: string | null = customerId
  for (let hop = 0; id && hop < 3; hop++) {
    const res: { data: { phone: string | null; phone_alt: string | null; merged_into_id: string | null } | null; error: unknown } = await admin
      .from('customers')
      .select('phone, phone_alt, merged_into_id')
      .eq('tenant_id', tenantId)
      .eq('id', id)
      .maybeSingle()
    const { data, error } = res
    if (error || !data) return false
    if (phoneDigits10(data.phone) === caller || phoneDigits10(data.phone_alt) === caller) return true
    id = data.merged_into_id
  }
  return false
}
