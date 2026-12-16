import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { createAdminClient } from '@/lib/supabase/admin'
import { appBaseUrl } from '@/lib/store/orders'
import { normalizeHost } from '@/lib/store/custom-domain'
import { loadPieceCounts, loadSitesForSettings } from '@/lib/storefront/sites-server'
import { loadStyleOptions } from '@/lib/storefront/styles-server'
import { loadWebsiteBillingView } from '@/lib/saas/addons-server'
import { STOREFRONT_LIMITS } from '@/lib/storefront/validation'
import { builderStartAddresses } from '@/lib/storefront/builder'
import { defaultSiteName } from '@/lib/storefront/sites'
import WebsitesContent from './content'

export const dynamic = 'force-dynamic'

const OWNER = new Set(['owner', 'chain_admin'])

/**
 * /settings/store/websites — the shop's own websites and their Storefront
 * API tokens (patches/0253). Owner / chain_admin only (the actions check
 * again with requireOwner); stores with retail only (rule 16).
 */
export default async function WebsitesPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (!ctx.tenantRole || !OWNER.has(ctx.tenantRole)) redirect('/settings/store')
  const { data: t, error } = await createAdminClient()
    .from('tenants')
    .select('has_retail, custom_domain, public_slug, public_catalog_enabled, name, dba')
    .eq('id', ctx.tenantId)
    .maybeSingle()
  if (error) throw new Error(`tenants: ${error.message}`)
  if (!t?.has_retail) redirect('/settings')
  const [sites, styles, billing, pieceCounts] = await Promise.all([
    loadSitesForSettings(ctx.tenantId),
    loadStyleOptions(ctx.tenantId),
    loadWebsiteBillingView(ctx.tenantId),
    loadPieceCounts(ctx.tenantId),
  ])
  const customDomain = t.custom_domain ? normalizeHost(t.custom_domain) : ''
  return (
    <WebsitesContent
      sites={sites}
      solCustomDomain={customDomain || null}
      apiBase={`${appBaseUrl()}/api/storefront/v1`}
      tokensPerSite={STOREFRONT_LIMITS.tokensPerSite}
      styles={styles}
      billing={billing}
      pieceCounts={pieceCounts}
      defaultName={defaultSiteName(t, sites.map((s) => s.name))}
      support={ctx.globalRole === 'superadmin'}
      builderHost={t.public_catalog_enabled ? (builderStartAddresses(t.public_slug)?.hosts[0] ?? null) : null}
    />
  )
}
