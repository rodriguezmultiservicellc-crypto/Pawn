import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { loadPortalSettings } from '@/lib/portal/settings-server'
import CustomerPortalContent from './content'

/**
 * Settings → Customer portal (Eddy, 2026-12-16; plan
 * docs/superpowers/plans/2026-12-16-portal-on-website.md). The "My account"
 * link a website shows (Pro and up) and — phase P2 — the shop's own portal
 * address (Chain). Owner / chain_admin only: an address of the shop is a
 * whole-store power like the Websites page, not a permission key (rule 56).
 */
export default async function CustomerPortalSettingsPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (ctx.tenantRole !== 'owner' && ctx.tenantRole !== 'chain_admin') redirect('/settings')
  const view = await loadPortalSettings(ctx.tenantId)
  return <CustomerPortalContent view={view} />
}
