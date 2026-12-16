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
import {
  cancelPendingByToken,
  loadOrderByToken,
  orderError,
  resumeSiteOrder,
  startCheckout,
  startZelleOrder,
  type CheckoutInput,
  type StartedOrder,
} from '@/lib/store/orders'
import type { Database, Json } from '@/types/database'
import { dec4 } from './money'
import { STOREFRONT_ERRORS, errorBody, fromOrderError, type StorefrontErrorCode } from './errors'
import { loadStoreFlags, requireCatalog } from './reads-server'
import { isSandboxTenant, sandboxStripeKey } from '@/lib/stripe/online'
import { shapeQuote, type QuoteJson } from './shape'
import { checkReturnUrl, fillToken, siteCancelRefusal } from './sites'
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

type Site = Pick<StorefrontCtx, 'tenantId' | 'siteId'>

/**
 * storefront_quote() for the CALLING site: a piece outside its "Pieces on
 * this website" is listed in `unavailable` (patches/0259). The site deleted
 * since its token was checked = `site_gone` (answered like a revoked token).
 */
async function quoteJson(site: Site, skus: string[], fulfillment: 'pickup' | 'ship', shipState: string | null) {
  // p_ship_state NULL = pickup (the generated Args type does not say it may be NULL).
  const args = {
    p_site_id: site.siteId,
    p_tenant_id: site.tenantId,
    p_skus: skus,
    p_fulfillment: fulfillment,
    p_ship_state: shipState,
  } as unknown as Fns['storefront_quote']['Args']
  const { data, error } = await createAdminClient().rpc('storefront_quote', args)
  if (error) {
    if (error.message.includes('storefront_site_gone')) return { ok: false as const, code: 'site_gone' as const }
    const code = orderError(error.message)
    if (code !== 'generic') return { ok: false as const, code }
    throw new Error(`storefront_quote: ${error.message}`)
  }
  return { ok: true as const, quote: data as unknown as QuoteJson }
}

export async function quoteForStorefront(site: Site, body: StorefrontQuoteBody): Promise<ApiResult> {
  if (!(await requireCatalog(site.tenantId))) return fail('catalog_off')
  const skus = uniqueSkus(body.skus)
  if (skus.length > STOREFRONT_LIMITS.skusMax) return fail('too_many_items')
  const flags = await loadStoreFlags(site.tenantId)
  if (!flags.checkout) return fail('checkout_off')
  if (body.fulfillment === 'pickup' ? !flags.pickup : !flags.ship) return fail('fulfillment_off')
  const q = await quoteJson(site, skus, body.fulfillment, body.fulfillment === 'ship' ? (body.ship_to?.state ?? null) : null)
  if (!q.ok) return fail(q.code === 'site_gone' ? 'unauthorized' : fromOrderError(q.code))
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

/** Which of these skus checkout would refuse right now for this site (storefront_quote's own list). */
async function unavailableSkus(site: Site, skus: string[]): Promise<string[]> {
  const q = await quoteJson(site, skus, 'pickup', null)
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
    // The site was deleted after its token was checked: like a revoked token.
    if (r.error === 'site_gone') return fail('unauthorized')
    const code = fromOrderError(r.error)
    if (code === 'item_unavailable') return fail(code, { skus: await unavailableSkus(ctx, skus) })
    return fail(code)
  }
  // A website order always carries its totals (startedOrderOrRelease in orders.ts).
  if (!r.order) throw new Error('storefront checkout: reserved order has no totals')
  return created(r.order, body.payment, body.payment === 'card' ? r.url : null)
}

/** POST /checkout's 201 — the same whether just reserved or rebuilt from the order (resumeSiteOrder). */
function created(order: StartedOrder, payment: 'card' | 'zelle', checkoutUrl: string | null): ApiResult {
  return {
    status: 201,
    body: {
      order_token: order.token,
      order_number: order.number,
      subtotal: dec4(order.subtotal),
      tax: dec4(order.tax),
      shipping: dec4(order.shipping),
      total: dec4(order.total),
      expires_at: new Date(order.expiresAt).toISOString(),
      payment,
      checkout_url: payment === 'card' ? checkoutUrl : null,
    },
  }
}

/** A claim older than this with its order on file is not running any more (storefront_idem_claim's own 2 minutes). */
const STUCK_CLAIM_MS = 2 * 60 * 1000

async function keepAnswer(ctx: StorefrontCtx, idemKey: string, result: ApiResult) {
  const { error } = await createAdminClient().rpc('storefront_idem_finish', {
    p_site_id: ctx.siteId,
    p_key: idemKey,
    p_status: result.status,
    p_body: result.body as Json,
  })
  // The order exists either way; a lost answer is rebuilt from it on a retry (resumeStuckClaim).
  if (error) console.error('[storefront.checkout] could not keep the answer', ctx.requestId, error.message)
}

/**
 * A retry found the key still pending. Under 2 minutes, the first try may be
 * running: 409 in_progress. Older, with its order on file, the first try
 * reserved and then lost its answer (process died, storefront_idem_finish
 * failed): answer from the order and keep that answer. Anything that cannot
 * be rebuilt safely stays 409 in_progress — the key is NEVER released here
 * (its order exists: a release would reserve twice).
 */
async function resumeStuckClaim(ctx: StorefrontCtx, body: StorefrontCheckoutBody, idemKey: string): Promise<ApiResult> {
  const inProgress = fail('idempotency_in_progress', undefined, { 'Retry-After': '5' })
  const { data: row, error } = await createAdminClient()
    .from('storefront_idempotency')
    .select('state, order_token, created_at')
    .eq('site_id', ctx.siteId)
    .eq('idem_key', idemKey)
    .maybeSingle()
  if (error) {
    console.error('[storefront.checkout] could not read the key', ctx.requestId, error.message)
    return inProgress
  }
  if (!row || row.state !== 'pending') return inProgress
  if (Date.now() - new Date(row.created_at).getTime() < STUCK_CLAIM_MS) return inProgress
  let resumed: Awaited<ReturnType<typeof resumeSiteOrder>>
  try {
    resumed = await resumeSiteOrder(ctx.tenantId, ctx.siteId, row.order_token)
  } catch (err) {
    console.error('[storefront.checkout] could not read the order of a stuck key', ctx.requestId, err)
    return inProgress
  }
  if (!resumed || resumed.payment !== body.payment) return inProgress
  const result = created(resumed.order, resumed.payment, resumed.checkoutUrl)
  await keepAnswer(ctx, idemKey, result)
  return result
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
  // The sandbox takes cards only on Sol's Stripe TEST key (patches/0267): say
  // so plainly when it is not set, before anything is reserved.
  if (body.payment === 'card' && !sandboxStripeKey() && (await isSandboxTenant(ctx.tenantId))) return fail('sandbox_card_off')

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
  if (claim.o_state === 'in_progress') return resumeStuckClaim(ctx, body, idemKey)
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
    await keepAnswer(ctx, idemKey, result)
  }
  return result
}

/**
 * The shopper came back from Stripe without paying (contract section 4).
 * Safe to call twice. Only a CARD order of the calling site: another site's
 * or Sol's own = 404; a Zelle order = 409 not_pending (siteCancelRefusal).
 */
export async function cancelForStorefront(ctx: Pick<StorefrontCtx, 'tenantId' | 'siteId'>, token: string): Promise<ApiResult> {
  const refusal = siteCancelRefusal(await loadOrderByToken(ctx.tenantId, token), ctx.siteId)
  if (refusal) return fail(refusal)
  const out = await cancelPendingByToken(ctx.tenantId, token)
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
