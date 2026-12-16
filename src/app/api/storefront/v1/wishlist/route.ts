/**
 * POST /api/storefront/v1/wishlist — a shopper hearted a piece on the
 * website (patches/0277). Body `{ sku, email?, phone?, name?, language? }`
 * (an email or a phone required) → 202 `{ accepted: true }`. Sol puts it on
 * the matching customer's Sales CRM wish list, or keeps it as a waiting
 * website wish for staff; the answer is the same either way.
 *
 * DELETE /api/storefront/v1/wishlist — un-hearted: same body (sku + the
 * email / phone it was sent with) → 200 `{ removed: true }`. Only what the
 * website itself sent is removed.
 *
 * 403 wishlist_off when the shop's Sales CRM is off (GET /shop.wishlist).
 * Write bucket, the token's own site.
 */

import { sfError, sfJson } from '@/lib/storefront/errors'
import { readJson, storefrontRoute, type StorefrontCtx } from '@/lib/storefront/route'
import { firstIssueField, storefrontWishSchema } from '@/lib/storefront/validation'
import { addWebsiteWish, removeWebsiteWish, type WishApiOutcome } from '@/lib/storefront/wishlist-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

async function handle(req: Request, ctx: StorefrontCtx, add: boolean): Promise<Response> {
  const raw = await readJson(req)
  if (raw === undefined) return sfError('invalid', ctx.requestId, { field: 'body' })
  const parsed = storefrontWishSchema.safeParse(raw)
  if (!parsed.success) return sfError('invalid', ctx.requestId, { field: firstIssueField(parsed.error) })
  const outcome: WishApiOutcome = add
    ? await addWebsiteWish(ctx.siteId, parsed.data)
    : await removeWebsiteWish(ctx.siteId, parsed.data)
  switch (outcome) {
    case 'accepted':
      return sfJson({ accepted: true }, { requestId: ctx.requestId, status: 202 })
    case 'removed':
      return sfJson({ removed: true }, { requestId: ctx.requestId })
    case 'off':
      return sfError('wishlist_off', ctx.requestId)
    case 'not_found':
      return sfError('not_found', ctx.requestId, { field: 'sku' })
    case 'invalid':
      return sfError('invalid', ctx.requestId, { field: 'email' })
    default:
      // site_gone: the token check passed a moment ago; treat as a refused token.
      return sfError('unauthorized', ctx.requestId)
  }
}

export const POST = storefrontRoute('write', (req, ctx) => handle(req, ctx, true))
export const DELETE = storefrontRoute('write', (req, ctx) => handle(req, ctx, false))
