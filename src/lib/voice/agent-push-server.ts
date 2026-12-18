import 'server-only'

/**
 * Save a store's AI agent script and send it to Retell (patches/0318, 0323) —
 * the ONE way: Admin's "Save and send to Retell" and the store's own save on
 * Settings → Phone agent both call it, after their own check (superadmin /
 * owner). A new draft of the store's agent with this script, the store's
 * greeting, end call + transfer ({{transfer_number}}), the live lookups the
 * store has on, Sol's webhooks and the post-call fields, published; then the
 * AI number points at it. Audited (never the script's text in full).
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { VOICE_FACT_COLUMNS, voiceFactsOf } from './calls-server'
import { readVoiceProfile } from './agent-profile'
import { greetingOf, lookupsOf } from './prompt'
import { pushStoreAgent, type PushStep } from './retell-api'
import { defaultTransfer, readTransferSchedule } from './transfer-schedule'

export type AgentPushResult =
  | { ok: true; numberLinked: boolean }
  | { ok: false; error: 'not_found' | 'no_agent' | 'prompt' | 'failed' }
  | { ok: false; error: 'retell'; step: PushStep; detail: string }

export async function saveAndPushAgent(tenantId: string, userId: string, promptIn: string, via: 'admin' | 'settings_phone_agent'): Promise<AgentPushResult> {
  const prompt = String(promptIn ?? '').trim()
  if (prompt.length < 50 || prompt.length > 30000) return { ok: false, error: 'prompt' }
  const admin = createAdminClient()
  const { data: t, error } = await admin
    .from('tenants')
    .select('retell_agent_id, retell_number, retell_transfer_number, retell_transfer_schedule, retell_profile, ' + VOICE_FACT_COLUMNS)
    .eq('id', tenantId)
    .maybeSingle()
  if (error) return { ok: false, error: 'failed' }
  if (!t) return { ok: false, error: 'not_found' }
  const row = t as unknown as {
    retell_agent_id: string | null
    retell_number: string | null
    retell_transfer_number: string | null
    retell_transfer_schedule: unknown
    retell_profile: unknown
  } & Parameters<typeof voiceFactsOf>[0]
  if (!row.retell_agent_id) return { ok: false, error: 'no_agent' }
  const { error: saveErr } = await admin.from('tenants').update({ retell_prompt: prompt, updated_at: new Date().toISOString() }).eq('id', tenantId)
  if (saveErr) return { ok: false, error: 'failed' }
  const facts = voiceFactsOf(row)
  const profile = readVoiceProfile(row.retell_profile)
  const look = lookupsOf(facts, profile)
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? '').replace(/\/$/, '')
  const base = `${appUrl}/api/webhooks/retell/${tenantId}`
  const r = await pushStoreAgent({
    agentId: row.retell_agent_id,
    agentName: `${facts.name} (Sol)`,
    prompt,
    beginMessage: greetingOf(facts.name, profile),
    transferTo: defaultTransfer({ retell_transfer_number: row.retell_transfer_number, phone: facts.phone }),
    hasSchedule: readTransferSchedule(row.retell_transfer_schedule).length > 0,
    webhookUrl: base,
    inboundUrl: `${base}/inbound`,
    repairStatusUrl: look.repairs ? `${base}/repair-status` : null,
    layawayStatusUrl: look.layaways ? `${base}/layaway-status` : null,
    callerLookupUrl: look.callerItems ? `${base}/caller-lookup` : null,
    number: row.retell_number,
  })
  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'tenants',
    recordId: tenantId,
    changes: { via, retell_push: r.ok ? { ok: true, version: r.version, number_linked: r.numberLinked } : { ok: false, step: r.step, error: r.error }, prompt_chars: prompt.length },
  })
  if (!r.ok) return { ok: false, error: 'retell', step: r.step, detail: r.error }
  await admin.from('tenants').update({ retell_pushed_at: new Date().toISOString() }).eq('id', tenantId)
  return { ok: true, numberLinked: r.numberLinked }
}
