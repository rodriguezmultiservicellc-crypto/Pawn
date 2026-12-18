import 'server-only'

/**
 * AI-answered phone calls (patches/0317). `phone_calls` has RLS on and NO
 * policy: every read and write here uses the service role, AFTER the caller
 * checked 'customers.phone_calls' (or the webhook checked Retell's signature
 * and the agent), and is filtered to the store.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import type { RetellCallRecord } from './retell'
import { defaultVoicePrompt, type VoiceStoreFacts } from './prompt'
import { readTransferSchedule, type TransferRule } from './transfer-schedule'
import { readVoiceProfile } from './agent-profile'

/** The Retell key Sol WRITES with (agents, prompts, numbers): RMS's account, Vercel RETELL_API_KEY, server only. */
export function retellApiKey(): string | null {
  return process.env.RETELL_API_KEY?.trim() || null
}

/**
 * The key Retell SIGNS webhooks with: only the account key carrying Retell's
 * "webhook" badge (Eddy, 2026-12-18: an editing key on RETELL_API_KEY made
 * every call 401). Vercel RETELL_WEBHOOK_KEY; while it is not set, the
 * editing key is tried (right only when it is also the webhook key).
 */
export function retellWebhookKey(): string | null {
  return process.env.RETELL_WEBHOOK_KEY?.trim() || retellApiKey()
}

export type CallRecordOutcome = 'recorded' | 'not_this_store' | 'failed'

/** Write a webhook's call — only when the agent is THIS store's and the store has voice answering on. */
export async function recordRetellCall(tenantId: string, call: RetellCallRecord): Promise<CallRecordOutcome> {
  const admin = createAdminClient()
  const { data: t, error } = await admin
    .from('tenants')
    .select('retell_agent_id, has_voice_answering')
    .eq('id', tenantId)
    .maybeSingle()
  if (error) {
    console.error('[voice] tenant read', error.message)
    return 'failed'
  }
  if (!t || !t.has_voice_answering || !t.retell_agent_id || t.retell_agent_id !== call.agentId) return 'not_this_store'
  const { error: wErr } = await admin.rpc('phone_call_record', {
    p_tenant: tenantId,
    p_call_id: call.callId,
    p_direction: call.direction,
    p_from: call.from as string,
    p_to: call.to as string,
    p_status: call.status,
    p_started_at: call.startedAt,
    p_ended_at: call.endedAt as string,
    p_duration_s: call.durationS as number,
    p_transcript: call.transcript as string,
    p_summary: call.summary as string,
    p_caller_name: call.callerName as string,
    p_message: call.message as string,
    p_escalated: call.escalated,
    p_analyzed: call.analyzed,
  })
  if (wErr) {
    console.error('[voice] record', wErr.message)
    return 'failed'
  }
  return 'recorded'
}

export type PhoneCallRow = {
  id: string
  /** retell = the AI answered; ringcentral = the store's RingCentral line (patches/0324). */
  source: 'retell' | 'ringcentral'
  direction: 'inbound' | 'outbound'
  fromNumber: string | null
  toNumber: string | null
  customerId: string | null
  customerName: string | null
  status: 'ringing' | 'answered' | 'completed' | 'missed'
  startedAt: string
  durationS: number | null
  transcript: string | null
  summary: string | null
  callerName: string | null
  message: string | null
  escalated: boolean
  analyzed: boolean
  handledAt: string | null
}

export const CALLS_PAGE = 200

/** The store's calls (AI and RingCentral), newest first (at most CALLS_PAGE). `open` = messages nobody handled yet. null = could not be read. */
export async function loadCalls(tenantId: string, filter: 'all' | 'open'): Promise<PhoneCallRow[] | null> {
  let q = createAdminClient()
    .from('phone_calls')
    .select(
      'id, source, direction, from_number, to_number, customer_id, status, started_at, duration_s, transcript, summary, caller_name, message_taken, escalated, analyzed, handled_at, customers(first_name, last_name)',
    )
    .eq('tenant_id', tenantId)
    .order('started_at', { ascending: false })
    .limit(CALLS_PAGE)
  if (filter === 'open') q = q.is('handled_at', null).not('message_taken', 'is', null)
  const { data, error } = await q
  if (error) {
    console.error('[voice] calls', error.message)
    return null
  }
  return (data ?? []).map((r) => {
    const c = r.customers as unknown as { first_name: string; last_name: string } | null
    return {
      id: r.id,
      source: r.source === 'ringcentral' ? 'ringcentral' : 'retell',
      direction: r.direction === 'outbound' ? 'outbound' : 'inbound',
      fromNumber: r.from_number,
      toNumber: r.to_number,
      customerId: r.customer_id,
      customerName: c ? `${c.first_name} ${c.last_name}`.trim() : null,
      status: r.status === 'missed' || r.status === 'ringing' || r.status === 'answered' ? r.status : 'completed',
      startedAt: r.started_at,
      durationS: r.duration_s,
      transcript: r.transcript,
      summary: r.summary,
      callerName: r.caller_name,
      message: r.message_taken,
      escalated: r.escalated,
      analyzed: r.analyzed,
      handledAt: r.handled_at,
    }
  })
}

/** Messages the AI took that nobody marked handled (the menu dot). Never throws (0). */
export async function countOpenCalls(tenantId: string): Promise<number> {
  const { count, error } = await createAdminClient()
    .from('phone_calls')
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', tenantId)
    .is('handled_at', null)
    .not('message_taken', 'is', null)
  if (error) return 0
  return count ?? 0
}

/** Mark a call handled (or open again). false = already that way / not this store's. */
export async function setCallHandled(tenantId: string, callId: string, userId: string, handled: boolean): Promise<boolean | null> {
  const { data, error } = await createAdminClient().rpc('phone_call_handled', { p_tenant: tenantId, p_call: callId, p_actor: userId, p_handled: handled })
  if (error) {
    console.error('[voice] handled', error.message)
    return null
  }
  return data === true
}

// ── Admin > Tenants > the store > Modules ──────────────────────────────

export type VoiceAdminView = {
  enabled: boolean
  agentId: string | null
  number: string | null
  /** Where a caller who asks for a person is transferred (patches/0319); null = the store's phone. */
  transferNumber: string | null
  /** The store's own phone (the transfer when no transfer number is set). */
  storePhone: string | null
  /** Transfer rules by day and time (patches/0320). */
  schedule: TransferRule[]
  /** The store's timezone (the rules are its clock). */
  timezone: string
  /** The store has repairs: the agent gets the repair_status lookup. */
  hasRepair: boolean
  /** What to paste as the agent's webhook in Retell. */
  webhookUrl: string
  /** RETELL_API_KEY is set on the server (sending the prompt needs it). */
  keySet: boolean
  /** RETELL_WEBHOOK_KEY is set (the webhook-badge key that signs calls). */
  webhookKeySet: boolean
  /** The prompt saved in Sol (patches/0318), or null = never saved. */
  prompt: string | null
  /** The prompt built from the store's own details (defaultVoicePrompt). */
  defaultPrompt: string
  /** When the prompt was last sent to Retell. */
  pushedAt: string | null
  /** When the store last saved its answers on Settings → Phone agent (patches/0323). */
  profileUpdatedAt: string | null
}

export async function loadVoiceAdminView(tenantId: string, appUrl: string): Promise<VoiceAdminView | null> {
  const { data, error } = await createAdminClient()
    .from('tenants')
    .select(
      'has_voice_answering, retell_agent_id, retell_number, retell_transfer_number, retell_transfer_schedule, timezone, retell_prompt, retell_profile, retell_profile_updated_at, retell_pushed_at, name, dba, address, city, state, zip, phone, email, public_hours, has_pawn, has_repair, has_retail',
    )
    .eq('id', tenantId)
    .maybeSingle()
  if (error || !data) return null
  return {
    enabled: data.has_voice_answering,
    agentId: data.retell_agent_id,
    number: data.retell_number,
    transferNumber: data.retell_transfer_number,
    storePhone: data.phone,
    schedule: readTransferSchedule(data.retell_transfer_schedule),
    timezone: data.timezone,
    hasRepair: data.has_repair,
    webhookUrl: `${appUrl.replace(/\/$/, '')}/api/webhooks/retell/${tenantId}`,
    keySet: !!retellApiKey(),
    webhookKeySet: !!process.env.RETELL_WEBHOOK_KEY?.trim(),
    prompt: data.retell_prompt,
    defaultPrompt: defaultVoicePrompt(voiceFactsOf(data), readVoiceProfile(data.retell_profile)),
    pushedAt: data.retell_pushed_at,
    profileUpdatedAt: data.retell_profile_updated_at,
  }
}

/** The tenants columns defaultVoicePrompt reads. */
export const VOICE_FACT_COLUMNS = 'name, dba, address, city, state, zip, phone, email, public_hours, has_pawn, has_repair, has_retail'

type VoiceFactRow = {
  name: string
  dba: string | null
  address: string | null
  city: string | null
  state: string | null
  zip: string | null
  phone: string | null
  email: string | null
  public_hours: unknown
  has_pawn: boolean
  has_repair: boolean
  has_retail: boolean
}

export function voiceFactsOf(r: VoiceFactRow): VoiceStoreFacts {
  return {
    name: r.dba?.trim() || r.name,
    address: r.address,
    city: r.city,
    state: r.state,
    zip: r.zip,
    phone: r.phone,
    email: r.email,
    hours: r.public_hours,
    hasPawn: r.has_pawn,
    hasRepair: r.has_repair,
    hasRetail: r.has_retail,
  }
}
