/** POST /api/storefront/v1/orders/{token}/cancel — the shopper came back without paying. */

import { sfJson } from '@/lib/storefront/errors'
import { cancelForStorefront } from '@/lib/storefront/checkout-server'
import { storefrontRoute } from '@/lib/storefront/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const POST = storefrontRoute<{ token: string }>('write', async (_req, ctx, params) => {
  const r = await cancelForStorefront(ctx.tenantId, params.token)
  return sfJson(r.body, { requestId: ctx.requestId, status: r.status, headers: r.headers })
})
