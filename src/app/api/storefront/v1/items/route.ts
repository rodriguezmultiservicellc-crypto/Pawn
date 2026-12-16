/**
 * GET /api/storefront/v1/items — a page of available pieces, newest change
 * first (contract section 3). Filters: category, metal, q, min_price,
 * max_price, updated_since; limit 1-200 (50); cursor.
 */

import { sfError, sfJson } from '@/lib/storefront/errors'
import { loadItemsForApi, requireCatalog } from '@/lib/storefront/reads-server'
import { storefrontRoute } from '@/lib/storefront/route'
import { firstIssueField, itemsQuerySchema } from '@/lib/storefront/validation'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = storefrontRoute('read', async (req, ctx) => {
  const parsed = itemsQuerySchema.safeParse(Object.fromEntries(new URL(req.url).searchParams))
  if (!parsed.success) return sfError('invalid', ctx.requestId, { field: firstIssueField(parsed.error) })
  const shop = await requireCatalog(ctx.tenantId)
  if (!shop) return sfError('catalog_off', ctx.requestId)
  const page = await loadItemsForApi(ctx.tenantId, ctx.siteId, shop.slug, parsed.data)
  if (!page.ok) return sfError('invalid', ctx.requestId, { field: page.field })
  return sfJson({ items: page.items, next_cursor: page.nextCursor }, { requestId: ctx.requestId })
})
