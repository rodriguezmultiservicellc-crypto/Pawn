import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { loadPhoneSystemView } from '@/lib/ringcentral/server'
import PhoneSystemContent from './content'

export const dynamic = 'force-dynamic'

/**
 * Settings → Phone system (patches/0324; Eddy, 2026-12-18: "add the ring
 * central like luna azul"): the store's own RingCentral account — its
 * credentials and call logging. Owner / chain_admin only, and only while the
 * store has the phone system on (Admin > Tenants > Modules).
 */
export default async function PhoneSystemSettingsPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (ctx.tenantRole !== 'owner' && ctx.tenantRole !== 'chain_admin') redirect('/settings')
  const view = await loadPhoneSystemView(ctx.tenantId)
  if (!view || !view.enabled) redirect('/settings')
  return <PhoneSystemContent view={view} />
}
