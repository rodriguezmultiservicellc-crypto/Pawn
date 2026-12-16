import 'server-only'

/**
 * POST /quote, POST /checkout, POST /orders/{token}/cancel (contract
 * section 4). Every one is a second door into Sol's own functions:
 * storefront_quote() → online_order_quote(); startCheckout /
 * startZelleOrder → storefront_reserve() → online_order_reserve(); the
 * payment is booked by the Stripe webhook → online_order_settle() as for
 * every online order (rule 42) — nothing here books a payment;
 * cancelPendingByToken() is the order page's own cancel.
 */

import { randomBytes } from 'node:crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import { cancelPendingByToken, orderError, startCheckout, startZelleOrder, type CheckoutInput } from '@/lib/store/orders'
import type { Database, Json } from '@/types/database'
import { dec4 } from './money'
import { STOREFRONT_ERRORS, errorBody, fromOrderError, type StorefrontErrorCode } from './errors'
import { loadStoreFlags, requireCatalog } from './reads-server'
import { shapeQuote, type QuoteJson } from './shape'
import { checkReturnUrl, fillToken } from './sites'
import type { StorefrontCtx } from './route'
import {
  STOREFRONT_LIMITS,
  requestFingerprint,
  uniqueSkus,
  type StorefrontCheckoutBody,
  type StorefrontQuoteBody,
} from './validation'

type Fns = Database['public']['Functions']

export type ApiResult = { status: number; body: unknown; headers?: Record<string, string> }

function fail(code: StorefrontErrorCode, extra?: { field?: string; skus?: string[] }, headers?: Record<string, string>): ApiResult {
  return { status: STOREFRONT_ERRORS[code], body: errorBody(code, extra), headers }
}

async function quoteJson(tenantId: string, skus: string[], fulfillment: 'pickup' | 'ship', shipState: string | null) {
  // p_ship_state NULL = pickup (the generated Args type does not say it may be NULL).
  const args = {
    p_tenant_id: tenantId,
    p_skus: skus,
    p_fulfillment: fulfillment,
    p_ship_state: shipState,
  } as unknown as Fns['storefront_quote']['Args']
  const { data, error } = await createAdminClient().rpc('storefront_quote', args)
  if (error) {
    const code = orderError(error.message)
    if (code !== 'generic') return { ok: false as const, code }
    throw new Error(`storefront_quote: ${error.message}`)
  }
  return { ok: true as const, quote: data as unknown as QuoteJson }
}

export async function quoteForStorefront(tenantId: string, body: StorefrontQuoteBody): Promise<ApiResult> {
  if (!(await requireCatalog(tenantId))) return fail('catalog_off')
  const skus = uniqueSkus(body.skus)
  if (skus.length > STOREFRONT_LIMITS.skusMax) return fail('too_many_items')
  const flags = await loadStoreFlags(tenantId)
  if (!flags.checkout) return fail('checkout_off')
  if (body.fulfillment === 'pickup' ? !flags.pickup : !flags.ship) return fail('fulfillment_off')
  const q = await quoteJson(tenantId, skus, body.fulfillment, body.fulfillment === 'ship' ? (body.ship_to?.state ?? null) : null)
  if (!q.ok) return fail(fromOrderError(q.code))
  return { status: 200, body: shapeQuote(q.quote) }
}

async function loadSite(tenantId: string, siteId: string): Promise<{ hosts: string[] } | null> {
  const { data, error } = await createAdminClient()
    .from('storefront_sites')
    .select('hosts')
    .eq('tenant_id', tenantId)
    .eq('id', siteId)
    .is('deleted_at', null)
    .maybeSingle()
  if (error) throw new Error(`storefront_sites: ${error.message}`)
  return data ? { hosts: data.hosts ?? [] } : null
}

/** Which of these skus checkout would refuse right now (storefront_quote's own list). */
async function unavailableSkus(tenantId: string, skus: string[]): Promise<string[]> {
  const q = await quoteJson(tenantId, skus, 'pickup', null)
  return q.ok ? q.quote.unavailable : []
}

async function runCheckout(
  ctx: StorefrontCtx,
  slug: string,
  body: StorefrontCheckoutBody,
  skus: string[],
  returnTemplate: string,
  token: string,
): Promise<ApiResult> {
  const input: CheckoutInput = {
    tenantId: ctx.tenantId,
    slug,
    itemIds: [],
    token,
    name: body.contact.name,
    email: body.contact.email,
    phone: body.contact.phone,
    language: body.language,
    fulfillment: body.fulfillment,
    address: body.fulfillment === 'ship' && body.address ? body.address : null,
    site: { id: ctx.siteId, skus, returnUrl: fillToken(returnTemplate, token) },
  }
  const r = body.payment === 'zelle' ? await startZelleOrder(input) : await startCheckout(input)
  if (!r.ok) {
    const code = fromOrderError(r.error)
    if (code === 'item_unavailable') return fail(code, { skus: await unavailableSkus(ctx.tenantId, skus) })
    return fail(code)
  }
  // A website order always carries its totals (startedOrderOrRelease in orders.ts).
  if (!r.order) throw new Error('storefront checkout: reserved order has no totals')
  return {
    status: 201,
    body: {
      order_token: r.order.token,
      order_number: r.order.number,
      subtotal: dec4(r.order.subtotal),
      tax: dec4(r.order.tax),
      shipping: dec4(r.order.shipping),
      total: dec4(r.order.total),
      expires_at: new Date(r.order.expiresAt).toISOString(),
      payment: body.payment,
      checkout_url: body.payment === 'card' ? r.url : null,
    },
  }
}

async function releaseKey(siteId: string, key: string) {
  const { error } = await createAdminClient().rpc('storefront_idem_release', { p_site_id: siteId, p_key: key })
  // Not released: a retry with this key waits (in_progress) until the claim is 2 minutes old.
  if (error) console.error('[storefront.checkout] could not release the key', error.message)
}

/**
 * The reserve, once per Idempotency-Key: same key + same body = the same
 * answer (nothing reserved twice); a different body = 409
 * idempotency_conflict. A 5xx is not kept, so the same key can be retried.
 */
export async function checkoutForStorefront(ctx: StorefrontCtx, body: StorefrontCheckoutBody, idemKey: string): Promise<ApiResult> {
  const shop = await requireCatalog(ctx.tenantId)
  if (!shop) return fail('catalog_off')
  const skus = uniqueSkus(body.skus)
  if (skus.length > STOREFRONT_LIMITS.skusMax) return fail('too_many_items')
  const site = await loadSite(ctx.tenantId, ctx.siteId)
  if (!site) return fail('unauthorized')
  const returnTemplate = checkReturnUrl(body.return_url, site.hosts)
  if (!returnTemplate) return fail('bad_return_url', { field: 'return_url' })

  const admin = createAdminClient()
  const token = randomBytes(32).toString('base64url')
  const { data: claimRows, error: claimErr } = await admin.rpc('storefront_idem_claim', {
    p_site_id: ctx.siteId,
    p_key: idemKey,
    p_hash: requestFingerprint(body),
    p_order_token: token,
  })
  if (claimErr) throw new Error(`storefront_idem_claim: ${claimErr.message}`)
  const claim = claimRows?.[0]
  if (!claim) throw new Error('storefront_idem_claim: no answer')
  if (claim.o_state === 'conflict') return fail('idempotency_conflict')
  if (claim.o_state === 'in_progress') return fail('idempotency_in_progress', undefined, { 'Retry-After': '5' })
  if (claim.o_state === 'replay') {
    if (!claim.o_status || claim.o_body == null) throw new Error('storefront_idem_claim: replay without an answer')
    return { status: claim.o_status, body: claim.o_body }
  }
  if (claim.o_state !== 'new') throw new Error(`storefront_idem_claim: unknown state ${claim.o_state}`)

  let result: ApiResult
  try {
    result = await runCheckout(ctx, shop.slug, body, skus, returnTemplate, token)
  } catch (err) {
    await releaseKey(ctx.siteId, idemKey)
    throw err
  }
  if (result.status >= 500) {
    await releaseKey(ctx.siteId, idemKey)
  } else {
    const { error } = await admin.rpc('storefront_idem_finish', {
      p_site_id: ctx.siteId,
      p_key: idemKey,
      p_status: result.status,
      p_body: result.body as Json,
    })
    // The order exists either way; a lost answer only means a retry waits (in_progress).
    if (error) console.error('[storefront.checkout] could not keep the answer', ctx.requestId, error.message)
  }
  return result
}

/** The shopper came back without paying (contract section 4). Safe to call twice. */
export async function cancelForStorefront(tenantId: string, token: string): Promise<ApiResult> {
  const out = await cancelPendingByToken(tenantId, token)
  switch (out) {
    case 'cancelled':
    case 'already_cancelled':
      return { status: 200, body: { status: 'cancelled' } }
    case 'not_found':
      return fail('not_found')
    case 'not_pending':
    case 'paid':
      return fail('not_pending')
    case 'failed':
      return fail('generic')
  }
}
