import 'server-only'

/**
 * What Sol links to on a shop's website (patches/0253; contract decisions
 * 1, 3, 4). Read with the service role: storefront_sites has no policy.
 */

import { createAdminClient } from '@/lib/supabase/admin'

/**
 * The order page template of the order's site while that site is live, or
 * null (deleted, unknown, or another shop's) — the order's messages then
 * link to Sol's own order page.
 */
export async function siteOrderTemplate(tenantId: string, siteId: string): Promise<string | null> {
  const { data, error } = await createAdminClient()
    .from('storefront_sites')
    .select('order_page_template')
    .eq('tenant_id', tenantId)
    .eq('id', siteId)
    .is('deleted_at', null)
    .maybeSingle()
  if (error) {
    console.error('[storefront.links] order template', error.message)
    return null
  }
  return data?.order_page_template ?? null
}

/**
 * The shop's oldest live site that has a product page template: where the
 * Google feed, the item page canonical and the home page canonical point.
 * Null when there is none — or when it cannot be read (a canonical link is
 * never worth failing a public page or the feed for).
 */
export async function siteLinks(tenantId: string): Promise<{ productTemplate: string; home: string } | null> {
  const { data, error } = await createAdminClient()
    .from('storefront_sites')
    .select('hosts, product_page_template')
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .not('product_page_template', 'is', null)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle()
  if (error) {
    console.error('[storefront.links] site links', error.message)
    return null
  }
  if (!data?.product_page_template || !data.hosts?.[0]) return null
  return { productTemplate: data.product_page_template, home: `https://${data.hosts[0]}/` }
}

/**
 * What GET /shop says that no public view holds: when the shop's public
 * facts last changed, and whether it offers Zelle (a recipient is set — the
 * recipient itself is shown only on a payable Zelle order).
 */
export async function shopMeta(tenantId: string): Promise<{ updatedAt: string; zelle: boolean }> {
  const admin = createAdminClient()
  const [{ data: t, error: tErr }, { data: s, error: sErr }] = await Promise.all([
    admin.from('tenants').select('updated_at').eq('id', tenantId).maybeSingle(),
    admin.from('settings').select('updated_at, zelle_recipient').eq('tenant_id', tenantId).maybeSingle(),
  ])
  if (tErr || sErr || !t) throw new Error(`shop_meta: ${tErr?.message ?? sErr?.message ?? 'no tenant'}`)
  const updatedAt =
    s?.updated_at && Date.parse(s.updated_at) > Date.parse(t.updated_at) ? s.updated_at : t.updated_at
  return { updatedAt, zelle: !!s?.zelle_recipient?.trim() }
}
