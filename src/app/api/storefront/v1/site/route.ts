/**
 * PUT /api/storefront/v1/site — the website sets its own addresses (T-3,
 * 2026-12-16): `{ "hosts": [...], "order_page": "https://…{token}…",
 * "product_page": "https://…{sku}…" | null }` → 200 `{ hosts, order_page,
 * product_page, changed }`. The lists are REPLACED on the token's own site.
 * Same rule as Settings (cleanSiteAddresses, the DB CHECKs); a refused value
 * is 422 bad_site with its `field`; a body not in that shape 422 invalid.
 * `product_page: null` = the Google feed and canonical links stay on Sol's
 * own pages. Write bucket.
 */

import { sfError, sfJson } from '@/lib/storefront/errors'
import { readJson, storefrontRoute } from '@/lib/storefront/route'
import { registerSiteAddresses } from '@/lib/storefront/site-addresses-server'
import { firstIssueField, storefrontSiteSchema } from '@/lib/storefront/validation'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const PUT = storefrontRoute('write', async (req, ctx) => {
  const raw = await readJson(req)
  if (raw === undefined) return sfError('invalid', ctx.requestId, { field: 'body' })
  const parsed = storefrontSiteSchema.safeParse(raw)
  if (!parsed.success) return sfError('invalid', ctx.requestId, { field: firstIssueField(parsed.error) })
  const r = await registerSiteAddresses(ctx, parsed.data)
  return sfJson(r.body, { requestId: ctx.requestId, status: r.status })
})
