/**
 * Live Sale (patches/0152) — server glue. The database holds the piece,
 * prices the order and writes the sale; this file calls those functions with
 * the service role (callers check the role first) and talks to Stripe.
 *
 *   holdLiveItem    clerk: live_order_hold (one piece for @handle)
 *   liveCheckout    buyer: forget an abandoned session, live_order_checkout,
 *                   then the same Checkout session the online store opens
 *   loadLiveHolds   the staff screen's list
 */

import 'server-only'
import { randomBytes, randomUUID } from 'node:crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  expireCheckoutSession,
  getStripeAccountIdForTenant,
  retrieveCheckoutSession,
} from '@/lib/stripe/payment-link'
import type { Database } from '@/types/database'
import { appBaseUrl, openCheckoutSession, orderError, orderStatusPath, type OrderError } from './orders'
import { liveHoldError, type LiveHoldError } from './live'

type Fns = Database['public']['Functions']

export async function holdLiveItem(args: {
  tenantId: string
  userId: string
  itemId: string
  handle: string
  price: number | null
}): Promise<{ ok: true; orderId: string; orderNumber: string; joined: boolean } | { ok: false; error: LiveHoldError }> {
  const holdArgs = {
    p_tenant_id: args.tenantId,
    p_user_id: args.userId,
    p_handle: args.handle,
    p_item_id: args.itemId,
    p_price: args.price,
    p_token: randomBytes(32).toString('base64url'),
  } as unknown as Fns['live_order_hold']['Args']
  const { data, error } = await createAdminClient().rpc('live_order_hold', holdArgs)
  const row = data?.[0]
  if (error || !row) {
    if (error) console.warn('[live.hold] refused', error.message)
    return { ok: false, error: liveHoldError(error?.message) }
  }
  return { ok: true, orderId: row.o_order_id, orderNumber: row.o_order_number, joined: row.o_joined }
}

export type LiveCheckoutInput = {
  tenantId: string
  slug: string
  token: string
  name: string
  email: string
  phone: string | null
  language: 'en' | 'es'
  fulfillment: 'pickup' | 'ship'
  address: { line1: string; line2: string | null; city: string; state: string; postal: string } | null
}

export type LiveCheckoutError = OrderError | 'order_not_pending' | 'payment_processing'

/**
 * The buyer pressed Pay. If an earlier Checkout session is attached, it is
 * made unpayable FIRST (expired at Stripe) and only then forgotten — so no
 * payment can land on a session the order no longer knows. A session Stripe
 * says is complete means the payment is on its way: nothing is changed.
 */
export async function liveCheckout(input: LiveCheckoutInput): Promise<{ ok: true; url: string } | { ok: false; error: LiveCheckoutError }> {
  const admin = createAdminClient()
  let accountId: string
  try {
    accountId = await getStripeAccountIdForTenant(input.tenantId)
  } catch {
    return { ok: false, error: 'stripe_not_connected' }
  }

  const { data: o } = await admin
    .from('online_orders')
    .select('id, source, status, stripe_session_id')
    .eq('tenant_id', input.tenantId)
    .eq('public_token', input.token)
    .maybeSingle()
  if (!o || o.source !== 'live' || o.status !== 'pending_payment') return { ok: false, error: 'order_not_pending' }

  if (o.stripe_session_id) {
    try {
      const prev = await retrieveCheckoutSession({ tenantId: input.tenantId, sessionId: o.stripe_session_id })
      if (prev.status === 'complete') return { ok: false, error: 'payment_processing' }
      if (prev.status === 'open') await expireCheckoutSession({ tenantId: input.tenantId, sessionId: prev.id })
    } catch (err) {
      console.error('[live.checkout] could not close the earlier session', err)
      return { ok: false, error: 'generic' }
    }
    const { error: detachErr } = await admin.rpc('live_order_detach_session', {
      p_tenant_id: input.tenantId,
      p_order_id: o.id,
      p_session_id: o.stripe_session_id,
    })
    if (detachErr) {
      console.error('[live.checkout] detach', detachErr.message)
      return { ok: false, error: 'generic' }
    }
  }

  const checkoutArgs = {
    p_tenant_id: input.tenantId,
    p_token: input.token,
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
  } as unknown as Fns['live_order_checkout']['Args']
  const { data, error } = await admin.rpc('live_order_checkout', checkoutArgs)
  const priced = data?.[0]
  if (error || !priced) {
    if (error) console.warn('[live.checkout] refused', error.message)
    const m = error?.message ?? ''
    if (m.includes('order_not_pending') || m.includes('checkout_in_progress')) return { ok: false, error: 'order_not_pending' }
    return { ok: false, error: orderError(m) }
  }

  try {
    const url = await openCheckoutSession({
      tenantId: input.tenantId,
      slug: input.slug,
      token: input.token,
      orderId: priced.o_order_id,
      orderTotal: Number(priced.o_total),
      orderExpiresAt: priced.o_expires_at,
      accountId,
      // A buyer may open the pay page more than once: one key per attempt.
      idempotencyKey: `live-order-${priced.o_order_id}-${randomUUID()}`,
    })
    return { ok: true, url }
  } catch (err) {
    // The hold stays; the buyer can press Pay again.
    console.error('[live.checkout] session failed', err)
    return { ok: false, error: 'generic' }
  }
}

export type LiveHoldRow = {
  id: string
  orderNumber: string
  handle: string
  status: string
  /** The buyer opened the link and is paying (a Checkout session is open). */
  inCheckout: boolean
  buyerName: string | null
  total: number
  expiresAt: string
  createdAt: string
  paidAt: string | null
  link: string | null
  items: Array<{ sku: string; description: string; price: number }>
}

/** Live holds of the last `days` days, newest first (staff screen). */
export async function loadLiveHolds(tenantId: string, days = 14): Promise<LiveHoldRow[]> {
  const admin = createAdminClient()
  const since = new Date(Date.now() - days * 86_400_000).toISOString()
  const [{ data: orders }, { data: t }] = await Promise.all([
    admin
      .from('online_orders')
      .select('id, order_number, live_handle, status, stripe_session_id, contact_name, total, expires_at, created_at, paid_at, public_token')
      .eq('tenant_id', tenantId)
      .eq('source', 'live')
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(300),
    admin.from('tenants').select('public_slug').eq('id', tenantId).maybeSingle(),
  ])
  const ids = (orders ?? []).map((o) => o.id)
  const { data: items } = ids.length
    ? await admin
        .from('online_order_items')
        .select('order_id, sku, description, unit_price, position')
        .in('order_id', ids)
        .order('position')
    : { data: [] }
  const byOrder = new Map<string, LiveHoldRow['items']>()
  for (const i of items ?? []) {
    const list = byOrder.get(i.order_id) ?? []
    list.push({ sku: i.sku, description: i.description, price: Number(i.unit_price) })
    byOrder.set(i.order_id, list)
  }
  const base = appBaseUrl()
  return (orders ?? []).map((o) => ({
    id: o.id,
    orderNumber: o.order_number,
    handle: o.live_handle ?? '',
    status: o.status,
    inCheckout: o.status === 'pending_payment' && !!o.stripe_session_id,
    buyerName: o.contact_name,
    total: Number(o.total),
    expiresAt: o.expires_at,
    createdAt: o.created_at,
    paidAt: o.paid_at,
    link: t?.public_slug ? `${base}${orderStatusPath(t.public_slug, o.public_token)}` : null,
    items: byOrder.get(o.id) ?? [],
  }))
}
