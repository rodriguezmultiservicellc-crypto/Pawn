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
import type { Database } from '@/types/database'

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
}

export function appBaseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3060'
  return raw.replace(/\/+$/, '')
}

export function orderStatusPath(slug: string, token: string): string {
  return `/s/${slug}/order/${token}`
}

/**
 * Reserve the pieces, open a Stripe Checkout session for the exact total,
 * and return its URL. If Stripe fails, the reservation is released at once.
 */
export async function startCheckout(input: CheckoutInput): Promise<{ ok: true; url: string } | { ok: false; error: OrderError }> {
  const admin = createAdminClient()
  const token = randomBytes(32).toString('base64url')

  // Fail before reserving if the shop cannot take cards.
  let stripe: OnlineStripe
  try {
    stripe = await onlineStripe(input.tenantId)
  } catch {
    return { ok: false, error: 'stripe_not_connected' }
  }

  const reserveArgs = {
    p_tenant_id: input.tenantId,
    p_item_ids: input.itemIds,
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
  } as unknown as Fns['online_order_reserve']['Args']
  const { data: reserved, error: reserveErr } = await admin.rpc('online_order_reserve', reserveArgs)
  const order = reserved?.[0]
  if (reserveErr || !order) {
    if (reserveErr) console.warn('[store.checkout] reserve refused', reserveErr.message)
    return { ok: false, error: orderError(reserveErr?.message) }
  }

  try {
    const url = await openCheckoutSession({
      tenantId: input.tenantId,
      slug: input.slug,
      token,
      orderId: order.o_order_id,
      orderTotal: Number(order.o_total),
      orderExpiresAt: order.o_expires_at,
      stripe,
      idempotencyKey: `online-order-${order.o_order_id}`,
    })
    return { ok: true, url }
  } catch (err) {
    console.error('[store.checkout] session failed; releasing', err)
    await releaseOrder(input.tenantId, order.o_order_id, 'cancelled')
    return { ok: false, error: 'generic' }
  }
}

/**
 * The cart's "Zelle" (patches/0172): online_order_reserve_zelle — the same
 * reservation and price as card, held settings.zelle_hold_hours, no Stripe.
 * The shopper lands on their order page, which shows how to send the Zelle.
 */
export async function startZelleOrder(input: CheckoutInput): Promise<{ ok: true; url: string } | { ok: false; error: OrderError | 'zelle_off' }> {
  const token = randomBytes(32).toString('base64url')
  const args = {
    p_tenant_id: input.tenantId,
    p_item_ids: input.itemIds,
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
  } as unknown as Fns['online_order_reserve_zelle']['Args']
  const { data, error } = await createAdminClient().rpc('online_order_reserve_zelle', args)
  if (error || !data?.[0]) {
    if (error) console.warn('[store.zelle] reserve refused', error.message)
    if (error?.message.includes('zelle_off')) return { ok: false, error: 'zelle_off' }
    return { ok: false, error: orderError(error?.message) }
  }
  return { ok: true, url: orderStatusPath(input.slug, token) }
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

  const body: Record<string, string | number> = {
    mode: 'payment',
    // Card only — see createCheckoutSession in lib/stripe/payment-link.ts.
    'allowed_payment_method_types[0]': 'card',
    success_url: `${base}${statusPath}?paid=1`,
    cancel_url: `${base}${statusPath}?cancelled=1`,
    client_reference_id: args.orderId,
    locale: row.language === 'es' ? 'es' : 'en',
    expires_at: expiresAt,
    'metadata[tenant_id]': args.tenantId,
    'metadata[kind]': 'online_order',
    'metadata[order_id]': args.orderId,
    'payment_intent_data[description]': `${row.source === 'live' ? 'Live sale' : 'Online order'} ${row.order_number}`,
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
  items: Array<{ sku: string; description: string; unitPrice: number }>
}

/** The shopper's view of an order, by its unguessable token. Never staff fields. */
export async function loadOrderByToken(tenantId: string, token: string): Promise<PublicOrder | null> {
  if (!/^[A-Za-z0-9_-]{32,64}$/.test(token)) return null
  const admin = createAdminClient()
  const { data: o } = await admin
    .from('online_orders')
    .select('id, tenant_id, order_number, status, source, live_handle, stripe_session_id, fulfillment, contact_name, language, subtotal, tax_amount, shipping_amount, total, expires_at, paid_at, ready_at, shipped_at, completed_at, carrier, tracking_number, payment_choice')
    .eq('tenant_id', tenantId)
    .eq('public_token', token)
    .maybeSingle()
  if (!o) return null
  const { data: items } = await admin
    .from('online_order_items')
    .select('sku, description, unit_price')
    .eq('order_id', o.id)
    .order('position')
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
    items: (items ?? []).map((i) => ({ sku: i.sku, description: i.description, unitPrice: Number(i.unit_price) })),
  }
}

/**
 * Cancel an unpaid order from the shopper's own page (Stripe "back" button).
 * A live hold is NOT cancelled: the piece stays held for the buyer until the
 * hold runs out, and the pay page lets them try again.
 *
 * The Checkout session they came back from is still payable (another tab,
 * the browser's Back): it is expired at Stripe before the pieces are let go.
 * If Stripe says it was paid, or cannot be asked, nothing is released — the
 * webhook posts the payment, or the order runs out on its own.
 */
export async function cancelPendingByToken(tenantId: string, token: string): Promise<void> {
  const order = await loadOrderByToken(tenantId, token)
  if (order && order.source === 'store' && order.status === 'pending_payment') {
    if ((await closeOrderCheckoutSession(tenantId, order.id)) !== 'closed') return
    await releaseOrder(tenantId, order.id, 'cancelled')
  }
}

type OrderMessageKind = 'online_order_confirmed' | 'online_order_ready' | 'online_order_shipped'

/** Bilingual customer message for an order (customer's language and channel). */
export async function sendOrderMessage(args: { tenantId: string; orderId: string; kind: OrderMessageKind }): Promise<void> {
  const admin = createAdminClient()
  const { data: o } = await admin
    .from('online_orders')
    .select('order_number, customer_id, total, public_token, fulfillment, language, carrier, tracking_number, tenant_id')
    .eq('id', args.orderId)
    .eq('tenant_id', args.tenantId)
    .maybeSingle()
  if (!o?.customer_id) return
  const { data: t } = await admin.from('tenants').select('public_slug').eq('id', args.tenantId).maybeSingle()
  const link = t?.public_slug ? `${appBaseUrl()}${orderStatusPath(t.public_slug, o.public_token)}` : ''
  const es = o.language === 'es'
  try {
    await dispatchMessage({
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
