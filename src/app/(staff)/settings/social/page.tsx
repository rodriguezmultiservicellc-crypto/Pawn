import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { loadSocialView } from '@/lib/social/channels-server'
import { socialErrorOf } from '@/lib/social/channels'
import SocialSettingsContent from './content'

export const dynamic = 'force-dynamic'

/**
 * Settings → Instagram (patches/0335; Eddy, 2026-12-19): the store connects
 * its own Instagram professional account so its pieces can be posted there.
 * Owner / chain_admin only, and only while the store has social posting on
 * (Admin > Tenants > Modules).
 */
export default async function SocialSettingsPage(props: { searchParams: Promise<{ error?: string; connected?: string }> }) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (ctx.tenantRole !== 'owner' && ctx.tenantRole !== 'chain_admin') redirect('/settings')
  const view = await loadSocialView(ctx.tenantId)
  if (!view.enabled) redirect('/settings')
  const sp = await props.searchParams
  const connected = sp.connected === 'connected' || sp.connected === 'reconnected' || sp.connected === 'pick' ? sp.connected : null
  return <SocialSettingsContent tenantId={ctx.tenantId} view={view} error={sp.error ? socialErrorOf(sp.error) : null} connected={connected} />
}
