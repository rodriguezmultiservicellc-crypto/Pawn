/**
 * GET /api/storefront/v1/items/{sku} — one piece; or { state: sold |
 * reserved } so the page can stay up; 404 for a sku that was never public.
 * The sku is used as Next hands it over, like the store's own item page.
 */

import { sfError, sfJson } from '@/lib/storefront/errors'
import { loadItemForApi, requireCatalog } from '@/lib/storefront/reads-server'
import { storefrontRoute } from '@/lib/storefront/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = storefrontRoute<{ sku: string }>('read', async (_req, ctx, params) => {
  const sku = params.sku.trim()
  if (!sku || sku.length > 64) return sfError('not_found', ctx.requestId)
  const shop = await requireCatalog(ctx.tenantId)
  if (!shop) return sfError('catalog_off', ctx.requestId)
  const item = await loadItemForApi(ctx.tenantId, ctx.siteId, shop.slug, sku)
  return item ? sfJson(item, { requestId: ctx.requestId }) : sfError('not_found', ctx.requestId)
})
