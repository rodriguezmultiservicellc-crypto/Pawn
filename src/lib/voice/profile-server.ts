import 'server-only'

/**
 * Settings → Phone agent (patches/0323): read and save the store's answers.
 * The caller checked owner / chain_admin; reads and the write use the service
 * role filtered to the store, and every save is audited.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { VOICE_FACT_COLUMNS, voiceFactsOf } from './calls-server'
import { cleanVoiceProfile, readVoiceProfile, type ProfileError, type VoiceAgentProfile } from './agent-profile'
import { defaultVoicePrompt, type VoiceStoreFacts } from './prompt'
import { saveAndPushAgent } from './agent-push-server'

export type VoiceProfileView = {
  facts: VoiceStoreFacts
  profile: VoiceAgentProfile
  updatedAt: string | null
  /** When Sol last sent the agent's script to Retell (a later save is not on the phone yet). */
  pushedAt: string | null
}

/** null = no such store, or it has no AI phone answering. */
export async function loadVoiceProfileView(tenantId: string): Promise<VoiceProfileView | null> {
  const { data, error } = await createAdminClient()
    .from('tenants')
    .select(`has_voice_answering, retell_profile, retell_profile_updated_at, retell_pushed_at, ${VOICE_FACT_COLUMNS}`)
    .eq('id', tenantId)
    .maybeSingle()
  if (error) throw new Error(`phone agent read: ${error.message}`)
  if (!data || !data.has_voice_answering) return null
  return {
    facts: voiceFactsOf(data),
    profile: readVoiceProfile(data.retell_profile),
    updatedAt: data.retell_profile_updated_at,
    pushedAt: data.retell_pushed_at,
  }
}

/** `live` = the new script reached the agent; 'later' = saved, but Retell did not take it now (Sol sends it). */
export type SaveVoiceProfileResult = { ok: true; live: boolean } | { ok: false; error: 'not_found' | 'invalid' | 'failed'; errors?: ProfileError[] }

export async function saveVoiceProfile(tenantId: string, userId: string, input: unknown): Promise<SaveVoiceProfileResult> {
  const clean = cleanVoiceProfile(input)
  if (!clean.ok) return { ok: false, error: 'invalid', errors: clean.errors }
  const admin = createAdminClient()
  const { data: before, error: readErr } = await admin
    .from('tenants')
    .select(`has_voice_answering, retell_profile, retell_agent_id, ${VOICE_FACT_COLUMNS}`)
    .eq('id', tenantId)
    .maybeSingle()
  if (readErr) return { ok: false, error: 'failed' }
  if (!before || !before.has_voice_answering) return { ok: false, error: 'not_found' }
  const { error } = await admin
    .from('tenants')
    .update({ retell_profile: clean.profile as never, retell_profile_updated_at: new Date().toISOString(), retell_profile_updated_by: userId })
    .eq('id', tenantId)
  if (error) {
    console.error('[voice] profile save', error.message)
    return { ok: false, error: 'failed' }
  }
  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'tenants',
    recordId: tenantId,
    changes: { via: 'settings_phone_agent', retell_profile_before: before.retell_profile ?? null, retell_profile_after: clean.profile },
  })
  // The script is rebuilt from the store's record and these answers and sent at once.
  if (!before.retell_agent_id) return { ok: true, live: false }
  const pushed = await saveAndPushAgent(tenantId, userId, defaultVoicePrompt(voiceFactsOf(before), clean.profile), 'settings_phone_agent')
  if (!pushed.ok) console.error('[voice] profile push', pushed.error, 'step' in pushed ? pushed.step : '')
  return { ok: true, live: pushed.ok }
}
