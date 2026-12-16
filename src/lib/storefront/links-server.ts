import 'server-only'

/**
 * What Sol links to on a shop's website (patches/0253; contract decisions
 * 1, 3, 4). Read with the service role: storefront_sites has no policy.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { sitePiecesOf, type SitePieces } from './pieces'
import { siteStyleOf } from './styles'
import type { ShopSite } from './shape'

/**
 * The order page template of the order's site while that site is live, or
 * null (deleted, suspended for billing, unknown, or another shop's) — the
 * order's messages then link to Sol's own order page.
 */
export async function siteOrderTemplate(tenantId: string, siteId: string): Promise<string | null> {
  const { data, error } = await createAdminClient()
    .from('storefront_sites')
    .select('order_page_template')
    .eq('tenant_id', tenantId)
    .eq('id', siteId)
    .is('deleted_at', null)
    .is('billing_suspended_at', null)
    // Only a website Sol approved is live (patches/0265).
    .eq('approval', 'approved')
    .maybeSingle()
  if (error) {
    console.error('[storefront.links] order template', error.message)
    return null
  }
  return data?.order_page_template ?? null
}

/**
 * The shop's oldest live site (not deleted, not suspended for billing) that
 * has a product page template: where the
 * Google feed, the item page canonical and the home page canonical point.
 * Null when there is none — or when it cannot be read (a canonical link is
 * never worth failing a public page or the feed for). `pieces` = which
 * pieces that site shows (patches/0259): a piece it does not show keeps Sol's
 * own page (`productLink` in src/lib/store/feed.ts).
 */
export async function siteLinks(
  tenantId: string,
): Promise<{ productTemplate: string; home: string; pieces: SitePieces } | null> {
  const { data, error } = await createAdminClient()
    .from('storefront_sites')
    .select('hosts, product_page_template, pieces')
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .is('billing_suspended_at', null)
    // Only a website Sol approved is live (patches/0265).
    .eq('approval', 'approved')
    .not('product_page_template', 'is', null)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle()
  if (error) {
    console.error('[storefront.links] site links', error.message)
    return null
  }
  if (!data?.product_page_template || !data.hosts?.[0]) return null
  return { productTemplate: data.product_page_template, home: `https://${data.hosts[0]}/`, pieces: sitePiecesOf(data.pieces) }
}

/**
 * What GET /shop says that no public view holds: when the shop's public
 * facts last changed (the calling site's own row included — a change of its
 * style sends shop.changed, patches/0256), whether it offers Zelle (a
 * recipient is set — the recipient itself is shown only on a payable Zelle
 * order), and the calling site's style + color (luxe / noir if the row holds
 * something else: both are always set) and which pieces it shows (patches/0259;
 * a change of it moves the site's updated_at and sends shop.changed) and its
 * webhook address (patches/0260; never the secret).
 */
export async function shopMeta(
  tenantId: string,
  siteId: string,
): Promise<{ updatedAt: string; zelle: boolean; wishlist: boolean; site: ShopSite }> {
  const admin = createAdminClient()
  const [{ data: t, error: tErr }, { data: s, error: sErr }, { data: site, error: wErr }] = await Promise.all([
    admin.from('tenants').select('updated_at, has_clienteling').eq('id', tenantId).maybeSingle(),
    admin.from('settings').select('updated_at, zelle_recipient').eq('tenant_id', tenantId).maybeSingle(),
    admin
      .from('storefront_sites')
      .select('style, style_variation, pieces, webhook_url, hosts, order_page_template, product_page_template, updated_at')
      .eq('tenant_id', tenantId)
      .eq('id', siteId)
      .is('deleted_at', null)
      .maybeSingle(),
  ])
  if (tErr || sErr || wErr || !t) {
    throw new Error(`shop_meta: ${tErr?.message ?? sErr?.message ?? wErr?.message ?? 'no tenant'}`)
  }
  const updatedAt = latestOf(t.updated_at, [s?.updated_at, site?.updated_at])
  return {
    updatedAt,
    zelle: !!s?.zelle_recipient?.trim(),
    // The Sales CRM keeps website wishes (patches/0277): GET /shop.wishlist.
    wishlist: t.has_clienteling === true,
    site: {
      id: siteId,
      ...siteStyleOf(site ?? null),
      pieces: sitePiecesOf(site?.pieces),
      webhookUrl: site?.webhook_url ?? null,
      hosts: site?.hosts ?? [],
      orderPageTemplate: site?.order_page_template ?? null,
      productPageTemplate: site?.product_page_template ?? null,
    },
  }
}

function latestOf(first: string, rest: Array<string | null | undefined>): string {
  let latest = first
  for (const at of rest) if (at && Date.parse(at) > Date.parse(latest)) latest = at
  return latest
}
