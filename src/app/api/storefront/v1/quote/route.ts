/** POST /api/storefront/v1/quote — prices skus; reserves nothing (contract section 4). */

import { sfError, sfJson } from '@/lib/storefront/errors'
import { quoteForStorefront } from '@/lib/storefront/checkout-server'
import { readJson, storefrontRoute } from '@/lib/storefront/route'
import { firstIssueField, storefrontQuoteSchema } from '@/lib/storefront/validation'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const POST = storefrontRoute('write', async (req, ctx) => {
  const raw = await readJson(req)
  if (raw === undefined) return sfError('invalid', ctx.requestId, { field: 'body' })
  const parsed = storefrontQuoteSchema.safeParse(raw)
  if (!parsed.success) return sfError('invalid', ctx.requestId, { field: firstIssueField(parsed.error) })
  const r = await quoteForStorefront(ctx.tenantId, parsed.data)
  return sfJson(r.body, { requestId: ctx.requestId, status: r.status, headers: r.headers })
})
