/**
 * GET /api/storefront/v1/shop — the shop and its online store settings
 * (contract section 3), and the calling token's site style as `site`
 * (patches/0256). Token required; 403 catalog_off when the public
 * catalog is off.
 */

import { sfError, sfJson } from '@/lib/storefront/errors'
import { loadShopForApi } from '@/lib/storefront/reads-server'
import { storefrontRoute } from '@/lib/storefront/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = storefrontRoute('read', async (_req, ctx) => {
  const shop = await loadShopForApi(ctx.tenantId, ctx.siteId)
  return shop ? sfJson(shop, { requestId: ctx.requestId }) : sfError('catalog_off', ctx.requestId)
})
