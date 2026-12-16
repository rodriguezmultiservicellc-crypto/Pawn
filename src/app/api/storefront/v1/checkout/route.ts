/**
 * POST /api/storefront/v1/checkout — reserves the pieces and starts the
 * payment (contract section 4). Idempotency-Key header required.
 */

import { sfError, sfJson } from '@/lib/storefront/errors'
import { checkoutForStorefront } from '@/lib/storefront/checkout-server'
import { readJson, storefrontRoute } from '@/lib/storefront/route'
import { IDEMPOTENCY_KEY_RE, firstIssueField, storefrontCheckoutSchema } from '@/lib/storefront/validation'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const POST = storefrontRoute('write', async (req, ctx) => {
  const key = req.headers.get('idempotency-key')?.trim() ?? ''
  if (!IDEMPOTENCY_KEY_RE.test(key)) return sfError('invalid', ctx.requestId, { field: 'Idempotency-Key' })
  const raw = await readJson(req)
  if (raw === undefined) return sfError('invalid', ctx.requestId, { field: 'body' })
  const parsed = storefrontCheckoutSchema.safeParse(raw)
  if (!parsed.success) return sfError('invalid', ctx.requestId, { field: firstIssueField(parsed.error) })
  const r = await checkoutForStorefront(ctx, parsed.data, key)
  return sfJson(r.body, { requestId: ctx.requestId, status: r.status, headers: r.headers })
})
