import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { loadVoiceProfileView } from '@/lib/voice/profile-server'
import PhoneAgentContent from './content'

/**
 * Settings → Phone agent (patches/0323; Eddy, 2026-12-18, from his "Call
 * agent setup questionnaire"): the store's answers for its AI phone agent,
 * with a live preview of the script. Owner / chain_admin only — what the
 * store's phone says is a whole-store setting like Websites (rule 56), not a
 * permission key. Shown only while the store has AI phone answering.
 */
export default async function PhoneAgentSettingsPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (ctx.tenantRole !== 'owner' && ctx.tenantRole !== 'chain_admin') redirect('/settings')
  const view = await loadVoiceProfileView(ctx.tenantId)
  if (!view) redirect('/settings')
  return <PhoneAgentContent view={view} />
}
