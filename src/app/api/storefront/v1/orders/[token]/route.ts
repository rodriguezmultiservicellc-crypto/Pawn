/**
 * GET /api/storefront/v1/orders/{token} — the shopper's view of one of this
 * SITE's orders (another site's or Sol's own = 404). Not gated by
 * catalog_off: an order stays readable.
 */

import { sfError, sfJson } from '@/lib/storefront/errors'
import { loadOrderForApi } from '@/lib/storefront/reads-server'
import { storefrontRoute } from '@/lib/storefront/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = storefrontRoute<{ token: string }>('read', async (_req, ctx, params) => {
  const order = await loadOrderForApi(ctx.tenantId, ctx.siteId, params.token)
  return order ? sfJson(order, { requestId: ctx.requestId }) : sfError('not_found', ctx.requestId)
})
