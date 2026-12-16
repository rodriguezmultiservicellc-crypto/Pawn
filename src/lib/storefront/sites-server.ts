import 'server-only'

/**
 * Settings → Online store → Websites reads (patches/0253). Service role
 * after the owner check of the page (the tables have no policy); never the
 * token hash. A failed read throws (rule 53).
 */

import { createAdminClient } from '@/lib/supabase/admin'

export type SettingsToken = {
  id: string
  hint: string
  createdAt: string
  lastUsedAt: string | null
  revokedAt: string | null
}

export type SettingsSite = {
  id: string
  name: string
  hosts: string[]
  orderPageTemplate: string
  productPageTemplate: string | null
  createdAt: string
  tokens: SettingsToken[]
}

export async function loadSitesForSettings(tenantId: string): Promise<SettingsSite[]> {
  const admin = createAdminClient()
  const { data: sites, error } = await admin
    .from('storefront_sites')
    .select('id, name, hosts, order_page_template, product_page_template, created_at')
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .order('created_at', { ascending: true })
  if (error) throw new Error(`storefront_sites: ${error.message}`)
  const ids = (sites ?? []).map((s) => s.id)
  let tokens: Array<{
    id: string
    site_id: string
    token_hint: string
    created_at: string
    last_used_at: string | null
    revoked_at: string | null
  }> = []
  if (ids.length) {
    const r = await admin
      .from('storefront_tokens')
      .select('id, site_id, token_hint, created_at, last_used_at, revoked_at')
      .eq('tenant_id', tenantId)
      .in('site_id', ids)
      .order('created_at', { ascending: false })
    if (r.error) throw new Error(`storefront_tokens: ${r.error.message}`)
    tokens = r.data ?? []
  }
  return (sites ?? []).map((s) => ({
    id: s.id,
    name: s.name,
    hosts: s.hosts ?? [],
    orderPageTemplate: s.order_page_template,
    productPageTemplate: s.product_page_template,
    createdAt: s.created_at,
    tokens: tokens
      .filter((k) => k.site_id === s.id)
      .map((k) => ({
        id: k.id,
        hint: k.token_hint,
        createdAt: k.created_at,
        lastUsedAt: k.last_used_at,
        revokedAt: k.revoked_at,
      })),
  }))
}
