/**
 * Online orders (patches/0078, PLAN-2026-11-13 Phase 3) — server side.
 *
 * The database does the money and stock work (reserve, release, paid,
 * advance). This file is the glue: it calls those functions with the
 * service role, creates the Stripe Checkout session on the shop's connected
 * account, and sends the customer messages.
 *
 * Trust: an online order is matched to a Stripe event by OUR row only
 * (stripe_session_id written when the session was created), the event's
 * account must be the shop's connected account, and the amount must equal
 * the order total in cents (checked inside online_order_paid).
 */

import 'server-only'
import { randomBytes } from 'node:crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import { stripeFetch } from '@/lib/stripe/http'
import { onlineStripe, type OnlineStripe } from '@/lib/stripe/online'
import {
  expireCheckoutSession,
  retrieveCheckoutSession,
  type CheckoutSession,
} from '@/lib/stripe/payment-link'
import { dispatchMessage } from '@/lib/comms/dispatch'
import { formatMoney } from '@/lib/format/money'
import { orderLinkFor, returnUrls } from '@/lib/storefront/sites'
import { siteOrderTemplate } from '@/lib/storefront/links-server'
import type { Database } from '@/types/database'
import { mainPhotoByItem, orderPagePath } from './order-photos'
import { pickupEmailBlock, pickupQrUrl } from './pickup-code'
import { pickupQrAttachment } from './pickup-code-server'

type Fns = Database['public']['Functions']

export { ORDER_ERRORS, orderError, type OrderError } from './orders-errors'
import { orderError, type OrderError } from './orders-errors'

export type CheckoutInput = {
  tenantId: string
  slug: string
  itemIds: string[]
  name: string
  email: string
  phone: string | null
  language: 'en' | 'es'
  fulfillment: 'pickup' | 'ship'
  address: { line1: string; line2: string | null; city: string; state: string; postal: string } | null
  /** The order's public token. Made here when not given (the Storefront API makes it first, for its Idempotency-Key). */
  token?: string
  /**
   * A website order (patches/0253): the pieces are named by sku and reserved
   * through storefront_reserve(), which marks the order source = 'site';
   * Stripe sends the shopper back to `returnUrl` (the site's order page,
   * token filled in). `itemIds` is not used then.
   */
  site?: { id: string; skus: string[]; returnUrl: string } | null
}

/** What was reserved — the API answers with it. */
export type StartedOrder = {
  id: string
  token: string
  number: string
  subtotal: number
  tax: number
  shipping: number
  total: number
  expiresAt: string
}

export function appBaseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3060'
  return raw.replace(/\/+$/, '')
}

export function orderStatusPath(slug: string, token: string): string {
  return orderPagePath(slug, token)
}

type ReserveRow = { o_order_id: string; o_order_number: string; o_total: number; o_expires_at: string }

/**
 * The one reserve: Sol's store (online_order_reserve / _zelle by piece id)
 * or a website (storefront_reserve by sku, which calls the same two
 * unchanged and marks the order source = 'site' — rule 42).
 */
async function reserveOrder(
  input: CheckoutInput,
  token: string,
  zelle: boolean,
): Promise<{ row: ReserveRow | null; error: string | null }> {
  const admin = createAdminClient()
  const contact = {
    p_token: token,
    p_name: input.name,
    p_email: input.email,
    p_phone: input.phone,
    p_language: input.language,
    p_fulfillment: input.fulfillment,
    p_ship_line1: input.address?.line1 ?? null,
    p_ship_line2: input.address?.line2 ?? null,
    p_ship_city: input.address?.city ?? null,
    p_ship_state: input.address?.state ?? null,
    p_ship_postal: input.address?.postal ?? null,
  }
  if (input.site) {
    const args = {
      p_site_id: input.site.id,
      p_tenant_id: input.tenantId,
      p_skus: input.site.skus,
      p_zelle: zelle,
      ...contact,
    } as unknown as Fns['storefront_reserve']['Args']
    const r = await admin.rpc('storefront_reserve', args)
    return { row: (r.data?.[0] as ReserveRow | undefined) ?? null, error: r.error?.message ?? null }
  }
  const args = { p_tenant_id: input.tenantId, p_item_ids: input.itemIds, ...contact }
  const r = zelle
    ? await admin.rpc('online_order_reserve_zelle', args as unknown as Fns['online_order_reserve_zelle']['Args'])
    : await admin.rpc('online_order_reserve', args as unknown as Fns['online_order_reserve']['Args'])
  return { row: (r.data?.[0] as ReserveRow | undefined) ?? null, error: r.error?.message ?? null }
}

/** The totals the database put on the order it just reserved. */
async function readStartedOrder(tenantId: string, orderId: string, token: string): Promise<StartedOrder | null> {
  const { data, error } = await createAdminClient()
    .from('online_orders')
    .select('order_number, subtotal, tax_amount, shipping_amount, total, expires_at')
    .eq('tenant_id', tenantId)
    .eq('id', orderId)
    .maybeSingle()
  if (error || !data) {
    console.error('[store.checkout] could not read the reserved order', error?.message)
    return null
  }
  return {
    id: orderId,
    token,
    number: data.order_number,
    subtotal: Number(data.subtotal),
    tax: Number(data.tax_amount),
    shipping: Number(data.shipping_amount),
    total: Number(data.total),
    expiresAt: data.expires_at,
  }
}

/**
 * A website order must answer with its totals: if they cannot be read, the
 * reservation is let go (`null`). Sol's own store does not use them and does
 * not read them (`order` is null) — its checkout is as before.
 */
async function startedOrderOrRelease(
  input: CheckoutInput,
  row: ReserveRow,
  token: string,
): Promise<{ order: StartedOrder | null } | null> {
  if (!input.site) return { order: null }
  const order = await readStartedOrder(input.tenantId, row.o_order_id, token)
  if (!order) {
    await releaseOrder(input.tenantId, row.o_order_id, 'cancelled')
    return null
  }
  return { order }
}

/**
 * storefront_reserve() refused because the website was deleted after its
 * token was checked: the API answers 401 unauthorized (not a 500, which would
 * free the Idempotency-Key and invite retries). Sol's own store never sees it.
 */
function siteGone(input: CheckoutInput, error: string | null): boolean {
  return !!input.site && !!error?.includes('storefront_site_gone')
}

/**
 * The 201 a website checkout answered, rebuilt from its order — for a retry
 * whose first try reserved and then could not keep its answer (the process
 * died, storefront_idem_finish failed). Only an order of THIS site. A card
 * order needs its Checkout session still OPEN (its url is the answer);
 * otherwise — no session yet, paid, expired, Stripe not answering — null:
 * the API keeps answering idempotency_in_progress, never a second reserve.
 */
export async function resumeSiteOrder(
  tenantId: string,
  siteId: string,
  token: string,
): Promise<{ order: StartedOrder; payment: 'card' | 'zelle'; checkoutUrl: string | null } | null> {
  const { data: o, error } = await createAdminClient()
    .from('online_orders')
    .select('id, order_number, status, payment_choice, stripe_session_id, storefront_site_id, subtotal, tax_amount, shipping_amount, total, expires_at')
    .eq('tenant_id', tenantId)
    .eq('public_token', token)
    .maybeSingle()
  if (error) throw new Error(`online_orders: ${error.message}`)
  if (!o || o.storefront_site_id !== siteId) return null
  const order: StartedOrder = {
    id: o.id,
    token,
    number: o.order_number,
    subtotal: Number(o.subtotal),
    tax: Number(o.tax_amount),
    shipping: Number(o.shipping_amount),
    total: Number(o.total),
    expiresAt: o.expires_at,
  }
  if (o.payment_choice === 'zelle') return { order, payment: 'zelle', checkoutUrl: null }
  if (o.status !== 'pending_payment' || !o.stripe_session_id) return null
  try {
    const session = await retrieveCheckoutSession({ tenantId, sessionId: o.stripe_session_id })
    if (session.status !== 'open' || !session.url) return null
    return { order, payment: 'card', checkoutUrl: session.url }
  } catch (err) {
    console.error('[store.checkout] could not read the checkout session', err)
    return null
  }
}

/**
 * Reserve the pieces, open a Stripe Checkout session for the exact total,
 * and return its URL. If Stripe fails, the reservation is released at once.
 * `order` is always set for a website order (input.site).
 */
export async function startCheckout(
  input: CheckoutInput,
): Promise<{ ok: true; url: string; order: StartedOrder | null } | { ok: false; error: OrderError | 'site_gone' }> {
  const token = input.token ?? randomBytes(32).toString('base64url')

  // Fail before reserving if the shop cannot take cards.
  let stripe: OnlineStripe
  try {
    stripe = await onlineStripe(input.tenantId)
  } catch {
    return { ok: false, error: 'stripe_not_connected' }
  }

  const { row, error } = await reserveOrder(input, token, false)
  if (error || !row) {
    if (error) console.warn('[store.checkout] reserve refused', error)
    if (siteGone(input, error)) return { ok: false, error: 'site_gone' }
    return { ok: false, error: orderError(error) }
  }
  const started = await startedOrderOrRelease(input, row, token)
  if (!started) return { ok: false, error: 'generic' }

  try {
    const url = await openCheckoutSession({
      tenantId: input.tenantId,
      slug: input.slug,
      token,
      orderId: row.o_order_id,
      orderTotal: Number(row.o_total),
      orderExpiresAt: row.o_expires_at,
      stripe,
      idempotencyKey: `online-order-${row.o_order_id}`,
      returnUrl: input.site?.returnUrl,
    })
    return { ok: true, url, order: started.order }
  } catch (err) {
    console.error('[store.checkout] session failed; releasing', err)
    await releaseOrder(input.tenantId, row.o_order_id, 'cancelled')
    return { ok: false, error: 'generic' }
  }
}

/**
 * The cart's "Zelle" (patches/0172): online_order_reserve_zelle — the same
 * reservation and price as card, held settings.zelle_hold_hours, no Stripe.
 * The shopper lands on their order page (Sol's, or the website's), which
 * shows how to send the Zelle. `order` is always set for a website order.
 */
export async function startZelleOrder(
  input: CheckoutInput,
): Promise<{ ok: true; url: string; order: StartedOrder | null } | { ok: false; error: OrderError | 'zelle_off' | 'site_gone' }> {
  const token = input.token ?? randomBytes(32).toString('base64url')
  const { row, error } = await reserveOrder(input, token, true)
  if (error || !row) {
    if (error) console.warn('[store.zelle] reserve refused', error)
    if (siteGone(input, error)) return { ok: false, error: 'site_gone' }
    if (error?.includes('zelle_off')) return { ok: false, error: 'zelle_off' }
    return { ok: false, error: orderError(error) }
  }
  const started = await startedOrderOrRelease(input, row, token)
  if (!started) return { ok: false, error: 'generic' }
  return { ok: true, url: input.site ? input.site.returnUrl : orderStatusPath(input.slug, token), order: started.order }
}

/** Stripe allows a Checkout session to live at most 24 hours. */
const STRIPE_SESSION_MAX_S = 23 * 3600 + 50 * 60

/**
 * Open the Stripe Checkout session for an order that is priced and has its
 * contact (store checkout and live-sale pay page alike), check Stripe's total
 * against the order to the cent, and attach it to the order — the webhook
 * matches the payment by that attachment only. If the attach fails, the
 * session is expired so nobody can pay a session no order knows about.
 * Throws on any failure; returns the URL to send the buyer to.
 */
export async function openCheckoutSession(args: {
  tenantId: string
  slug: string
  token: string
  orderId: string
  orderTotal: number
  orderExpiresAt: string
  /** Where the shop's online payments run (onlineStripe, patches/0183). */
  stripe: OnlineStripe
  idempotencyKey: string
  /** A website order: Stripe returns to the site's order page (token filled in) instead of Sol's. */
  returnUrl?: string
}): Promise<string> {
  const admin = createAdminClient()
  const [{ data: row }, { data: lines }] = await Promise.all([
    admin.from('online_orders').select('order_number, source, tax_amount, shipping_amount, contact_email, language')
      .eq('id', args.orderId).single(),
    admin.from('online_order_items').select('sku, description, unit_price')
      .eq('order_id', args.orderId).order('position'),
  ])
  if (!row) throw new Error('order_row_missing')

  const base = appBaseUrl()
  const statusPath = orderStatusPath(args.slug, args.token)
  // Stripe needs ≥ 30 minutes (and ≤ 24 h); the sweep gives the order 5 more
  // minutes of grace, so a payment completed at the last second still finds it.
  const now = Math.floor(Date.now() / 1000)
  const expiresAt = Math.max(
    Math.min(Math.floor(new Date(args.orderExpiresAt).getTime() / 1000), now + STRIPE_SESSION_MAX_S),
    now + 30 * 60 + 30,
  )

  const back = args.returnUrl
    ? returnUrls(args.returnUrl)
    : { success: `${base}${statusPath}?paid=1`, cancel: `${base}${statusPath}?cancelled=1` }

  const body: Record<string, string | number> = {
    mode: 'payment',
    // Card only — see createCheckoutSession in lib/stripe/payment-link.ts.
    'allowed_payment_method_types[0]': 'card',
    success_url: back.success,
    cancel_url: back.cancel,
    client_reference_id: args.orderId,
    locale: row.language === 'es' ? 'es' : 'en',
    expires_at: expiresAt,
    'metadata[tenant_id]': args.tenantId,
    'metadata[kind]': 'online_order',
    'metadata[order_id]': args.orderId,
    'payment_intent_data[description]': `${row.source === 'live' ? 'Live sale' : row.source === 'site' ? 'Website order' : 'Online order'} ${row.order_number}`,
  }
  if (row.contact_email) body.customer_email = row.contact_email
  let i = 0
  const addLine = (name: string, amount: number) => {
    body[`line_items[${i}][price_data][currency]`] = 'usd'
    body[`line_items[${i}][price_data][unit_amount]`] = Math.round(amount * 100)
    body[`line_items[${i}][price_data][product_data][name]`] = name.slice(0, 250)
    body[`line_items[${i}][quantity]`] = 1
    i++
  }
  for (const l of lines ?? []) addLine(`${l.description} (${l.sku})`, Number(l.unit_price))
  if (Number(row.shipping_amount) > 0) addLine(row.language === 'es' ? 'Envío' : 'Shipping', Number(row.shipping_amount))
  if (Number(row.tax_amount) > 0) addLine(row.language === 'es' ? 'Impuesto de venta' : 'Sales tax', Number(row.tax_amount))

  const session = await stripeFetch<CheckoutSession>('/checkout/sessions', {
    method: 'POST',
    body,
    accountId: args.stripe.accountId,
    apiKey: args.stripe.apiKey,
    idempotencyKey: args.idempotencyKey,
  })
  if (!session.url) throw new Error('stripe_no_url')
  // Stripe's total must be the order's total to the cent.
  if (session.amount_total !== Math.round(args.orderTotal * 100)) {
    await expireCheckoutSession({ tenantId: args.tenantId, sessionId: session.id }).catch(() => {})
    throw new Error('stripe_amount_mismatch')
  }

  const attachArgs = {
    p_tenant_id: args.tenantId,
    p_order_id: args.orderId,
    p_session_id: session.id,
    p_account_id: args.stripe.chargeAccountId,
  } as unknown as Fns['online_order_attach_session']['Args']
  const { error: attachErr } = await admin.rpc('online_order_attach_session', attachArgs)
  if (attachErr) {
    await expireCheckoutSession({ tenantId: args.tenantId, sessionId: session.id }).catch(() => {})
    throw new Error(attachErr.message)
  }
  return session.url
}

export async function releaseOrder(tenantId: string, orderId: string, reason: 'expired' | 'cancelled'): Promise<boolean> {
  const { data, error } = await createAdminClient().rpc('online_order_release', {
    p_tenant_id: tenantId,
    p_order_id: orderId,
    p_reason: reason,
  })
  if (error) console.error('[store.release]', error.message)
  return data === true
}

/**
 * Before an unpaid order's pieces go back to stock on someone's say-so (the
 * shopper's "back" from Stripe, the clerk's Release): its Checkout session is
 * made unpayable at Stripe FIRST. Released with the session still open, a
 * late payment charges a card for a piece that may be sold by then
 * (needs_refund).
 *
 *   closed   no session, or Stripe says it can no longer be paid — release
 *   paid     Stripe says complete: the payment is on its way — change nothing
 *   failed   Stripe could not be asked — change nothing; the order keeps its
 *            pieces until its own time runs out
 */
export async function closeOrderCheckoutSession(
  tenantId: string,
  orderId: string,
): Promise<'closed' | 'paid' | 'failed'> {
  const { data: o, error } = await createAdminClient()
    .from('online_orders')
    .select('stripe_session_id')
    .eq('tenant_id', tenantId)
    .eq('id', orderId)
    .maybeSingle()
  if (error) {
    console.error('[store.release] could not read the order', error.message)
    return 'failed'
  }
  if (!o?.stripe_session_id) return 'closed'
  try {
    const session = await retrieveCheckoutSession({ tenantId, sessionId: o.stripe_session_id })
    if (session.status === 'complete') return 'paid'
    if (session.status === 'open') await expireCheckoutSession({ tenantId, sessionId: session.id })
    return 'closed'
  } catch (err) {
    console.error('[store.release] could not close the checkout session', err)
    return 'failed'
  }
}

export type PublicOrder = {
  id: string
  tenantId: string
  orderNumber: string
  status: string
  /** store = website checkout; live = held on a live sale, paid by link (patches/0152). */
  source: 'store' | 'live'
  liveHandle: string | null
  /** Unpaid with a Checkout session open (the buyer started paying). */
  inCheckout: boolean
  /** A live hold the buyer can still pay (unpaid, not past its time). */
  livePayable: boolean
  /** 'zelle' = the buyer chose Zelle; the shop waits for the transfer (patches/0170). */
  paymentChoice: 'zelle' | null
  /** A website order waiting for its Zelle (unpaid, not past its hold — patches/0172). */
  zellePayable: boolean
  /** NULL on a live hold until the buyer fills the pay page. */
  fulfillment: 'pickup' | 'ship' | null
  contactName: string | null
  language: 'en' | 'es'
  subtotal: number
  taxAmount: number
  shippingAmount: number
  total: number
  expiresAt: string
  paidAt: string | null
  readyAt: string | null
  shippedAt: string | null
  completedAt: string | null
  carrier: string | null
  trackingNumber: string | null
  /** `photoId` = the piece's main photo (order-photos.ts), shown through the order's own photo route. */
  items: Array<{ sku: string; description: string; unitPrice: number; photoId: string | null }>
  /** The website the order came from (patches/0253); null = Sol's store or a live sale. */
  siteId: string | null
  createdAt: string
  /** What the order was quoted, by tax line (online_orders.tax_breakdown). */
  taxBreakdown: unknown
}

/** An order's public token (online_orders.public_token). */
export const ORDER_TOKEN_RE = /^[A-Za-z0-9_-]{32,64}$/

/**
 * The main photo of each piece of an order (deleted photos left out). Display
 * only: a failed read shows the order without photos, and says so in the log.
 */
async function orderMainPhotos(tenantId: string, itemIds: string[]): Promise<Map<string, string>> {
  if (itemIds.length === 0) return new Map()
  const { data, error } = await createAdminClient()
    .from('inventory_item_photos')
    .select('id, item_id, position, is_primary')
    .eq('tenant_id', tenantId)
    .in('item_id', itemIds)
    .is('deleted_at', null)
  if (error) {
    console.error('[store.order] photos not read', error.message)
    return new Map()
  }
  return mainPhotoByItem(data ?? [])
}

/**
 * The storage path of a photo of a piece ON the order with this token, or
 * null (another shop's, another order's, a deleted photo, a bad token).
 * The gate of /s/<slug>/order/<token>/img/<photo>.
 */
export async function orderPhotoStoragePath(tenantId: string, token: string, photoId: string): Promise<string | null> {
  if (!ORDER_TOKEN_RE.test(token)) return null
  const admin = createAdminClient()
  const { data: o } = await admin
    .from('online_orders')
    .select('id')
    .eq('tenant_id', tenantId)
    .eq('public_token', token)
    .maybeSingle()
  if (!o) return null
  const { data: photo } = await admin
    .from('inventory_item_photos')
    .select('item_id, storage_path')
    .eq('tenant_id', tenantId)
    .eq('id', photoId)
    .is('deleted_at', null)
    .maybeSingle()
  if (!photo?.storage_path) return null
  const { data: line } = await admin
    .from('online_order_items')
    .select('id')
    .eq('tenant_id', tenantId)
    .eq('order_id', o.id)
    .eq('inventory_item_id', photo.item_id)
    .limit(1)
    .maybeSingle()
  return line ? photo.storage_path : null
}

/** The shopper's view of an order, by its unguessable token. Never staff fields. */
export async function loadOrderByToken(tenantId: string, token: string): Promise<PublicOrder | null> {
  if (!ORDER_TOKEN_RE.test(token)) return null
  const admin = createAdminClient()
  const { data: o } = await admin
    .from('online_orders')
    .select('id, tenant_id, order_number, status, source, live_handle, stripe_session_id, fulfillment, contact_name, language, subtotal, tax_amount, shipping_amount, total, expires_at, paid_at, ready_at, shipped_at, completed_at, carrier, tracking_number, payment_choice, created_at, tax_breakdown, storefront_site_id')
    .eq('tenant_id', tenantId)
    .eq('public_token', token)
    .maybeSingle()
  if (!o) return null
  const { data: items } = await admin
    .from('online_order_items')
    .select('sku, description, unit_price, inventory_item_id')
    .eq('order_id', o.id)
    .order('position')
  const photos = await orderMainPhotos(tenantId, (items ?? []).map((i) => i.inventory_item_id))
  return {
    id: o.id,
    tenantId: o.tenant_id,
    orderNumber: o.order_number,
    status: o.status,
    source: o.source === 'live' ? 'live' : 'store',
    liveHandle: o.live_handle,
    inCheckout: o.status === 'pending_payment' && !!o.stripe_session_id,
    paymentChoice: o.payment_choice === 'zelle' ? 'zelle' : null,
    zellePayable:
      o.source !== 'live' && o.payment_choice === 'zelle' && o.status === 'pending_payment' &&
      new Date(o.expires_at).getTime() > Date.now(),
    livePayable: o.source === 'live' && o.status === 'pending_payment' && new Date(o.expires_at).getTime() > Date.now(),
    fulfillment: o.fulfillment === 'pickup' || o.fulfillment === 'ship' ? o.fulfillment : null,
    contactName: o.contact_name,
    language: o.language === 'es' ? 'es' : 'en',
    subtotal: Number(o.subtotal),
    taxAmount: Number(o.tax_amount),
    shippingAmount: Number(o.shipping_amount),
    total: Number(o.total),
    expiresAt: o.expires_at,
    paidAt: o.paid_at,
    readyAt: o.ready_at,
    shippedAt: o.shipped_at,
    completedAt: o.completed_at,
    carrier: o.carrier,
    trackingNumber: o.tracking_number,
    items: (items ?? []).map((i) => ({
      sku: i.sku,
      description: i.description,
      unitPrice: Number(i.unit_price),
      photoId: photos.get(i.inventory_item_id) ?? null,
    })),
    siteId: o.storefront_site_id ?? null,
    createdAt: o.created_at,
    taxBreakdown: o.tax_breakdown,
  }
}

export type CancelOutcome = 'cancelled' | 'already_cancelled' | 'not_pending' | 'paid' | 'failed' | 'not_found'

/**
 * Cancel an unpaid order from the shopper's own page (Stripe "back" button)
 * or the website (POST /orders/{token}/cancel). A live hold is NOT
 * cancelled: the piece stays held for the buyer until the hold runs out, and
 * the pay page lets them try again.
 *
 * The Checkout session they came back from is still payable (another tab,
 * the browser's Back): it is expired at Stripe before the pieces are let go.
 * If Stripe says it was paid ('paid'), or cannot be asked ('failed'),
 * nothing is released — the webhook posts the payment, or the order runs
 * out on its own.
 */
export async function cancelPendingByToken(tenantId: string, token: string): Promise<CancelOutcome> {
  const order = await loadOrderByToken(tenantId, token)
  if (!order) return 'not_found'
  if (order.status === 'cancelled') return 'already_cancelled'
  if (order.source !== 'store' || order.status !== 'pending_payment') return 'not_pending'
  const closed = await closeOrderCheckoutSession(tenantId, order.id)
  if (closed !== 'closed') return closed
  if (await releaseOrder(tenantId, order.id, 'cancelled')) return 'cancelled'
  // Not released: something else moved it first (paid, ran out, another
  // cancel) — or the release failed, and the order is still waiting.
  const now = await loadOrderByToken(tenantId, token)
  if (now?.status === 'cancelled') return 'already_cancelled'
  if (!now || now.status === 'pending_payment') return 'failed'
  return 'not_pending'
}

type OrderMessageKind = 'online_order_confirmed' | 'online_order_ready' | 'online_order_shipped'

/** Bilingual customer message for an order (customer's language and channel). */
export async function sendOrderMessage(args: { tenantId: string; orderId: string; kind: OrderMessageKind }): Promise<void> {
  const admin = createAdminClient()
  const { data: o } = await admin
    .from('online_orders')
    .select('order_number, customer_id, total, public_token, fulfillment, language, carrier, tracking_number, tenant_id, storefront_site_id')
    .eq('id', args.orderId)
    .eq('tenant_id', args.tenantId)
    .maybeSingle()
  if (!o?.customer_id) return
  const { data: t } = await admin.from('tenants').select('public_slug').eq('id', args.tenantId).maybeSingle()
  const solLink = t?.public_slug ? `${appBaseUrl()}${orderStatusPath(t.public_slug, o.public_token)}` : ''
  // A website order links to the website while its site is live (contract decision 1).
  const siteTemplate = o.storefront_site_id ? await siteOrderTemplate(args.tenantId, o.storefront_site_id) : null
  const link = orderLinkFor({ solLink, siteTemplate, token: o.public_token })
  const es = o.language === 'es'
  // Ready for pickup: the email carries the pickup QR code (the order's STAFF
  // page — the clerk scans it to pull the order up) with the order number and
  // the photo ID reminder (pickup-code.ts). Email only, never the text.
  let emailExtra: Parameters<typeof dispatchMessage>[0]['emailExtra']
  if (args.kind === 'online_order_ready' && o.fulfillment === 'pickup') {
    const qr = await pickupQrAttachment(pickupQrUrl(appBaseUrl(), args.orderId))
    const block = (language: 'en' | 'es') =>
      pickupEmailBlock({ language, orderNumber: o.order_number, withImage: qr !== null })
    emailExtra = { byLanguage: { en: block('en'), es: block('es') }, attachments: qr ? [qr] : [] }
  }
  try {
    await dispatchMessage({
      emailExtra,
      tenantId: args.tenantId,
      customerId: o.customer_id,
      kind: args.kind,
      automatic: true,
      vars: {
        order_number: o.order_number,
        amount: formatMoney(Number(o.total)),
        order_link: link,
        carrier: o.carrier ?? '',
        tracking_number: o.tracking_number ?? '',
        fulfillment_next:
          o.fulfillment === 'ship'
            ? es ? 'enviado' : 'shipped'
            : es ? 'listo para recoger' : 'ready for pickup',
      },
    })
  } catch (err) {
    // A message failure never undoes an order; message_log records it.
    console.error('[store.message]', args.kind, err)
  }
}
