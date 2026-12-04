/**
 * Live Sale (patches/0152) — server glue. The database holds the piece,
 * prices the order and writes the sale; this file calls those functions with
 * the service role (callers check the role first) and talks to Stripe.
 *
 *   holdLiveItem    clerk: live_order_hold (one piece for @handle)
 *   liveCheckout    buyer: forget an abandoned session, live_order_checkout,
 *                   then the same Checkout session the online store opens
 *   liveChooseZelle buyer: same, but live_order_choose_zelle — no Stripe;
 *                   the shop waits for the transfer (patches/0170)
 *   loadShopZelle   the shop's Zelle, for the pay page and the message
 *   loadLiveHolds   the staff screen's list
 */

import 'server-only'
import { randomBytes, randomUUID } from 'node:crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  expireCheckoutSession,
  retrieveCheckoutSession,
} from '@/lib/stripe/payment-link'
import { onlineStripe, type OnlineStripe } from '@/lib/stripe/online'
import type { Database } from '@/types/database'
import { appBaseUrl, openCheckoutSession, orderError, orderStatusPath, type OrderError } from './orders'
import { liveHoldError, type LiveHoldError } from './live'
import { loadLayawayTerms } from '@/lib/pos/layaway-terms-server'
import { initialLayawayTerm } from '@/lib/pos/layaway-terms'
import { fractionToPercent } from '@/lib/format/money'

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
  let stripe: OnlineStripe
  try {
    stripe = await onlineStripe(input.tenantId)
  } catch {
    return { ok: false, error: 'stripe_not_connected' }
  }

  const closed = await closeEarlierSession(input)
  if (!closed.ok) return closed

  const { data, error } = await admin.rpc('live_order_checkout', buyerArgs(input) as unknown as Fns['live_order_checkout']['Args'])
  const priced = data?.[0]
  if (error || !priced) {
    if (error) console.warn('[live.checkout] refused', error.message)
    return { ok: false, error: buyerError(error?.message) }
  }

  try {
    const url = await openCheckoutSession({
      tenantId: input.tenantId,
      slug: input.slug,
      token: input.token,
      orderId: priced.o_order_id,
      orderTotal: Number(priced.o_total),
      orderExpiresAt: priced.o_expires_at,
      stripe,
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

/**
 * The buyer chose Zelle (patches/0170): same contact / pickup-or-ship /
 * price-with-tax as card (live_order_choose_zelle runs live_order_checkout),
 * no Stripe session. An earlier card session is closed first, like Pay.
 */
export async function liveChooseZelle(
  input: LiveCheckoutInput,
): Promise<{ ok: true } | { ok: false; error: LiveCheckoutError | 'zelle_off' }> {
  const closed = await closeEarlierSession(input)
  if (!closed.ok) return closed
  const { data, error } = await createAdminClient().rpc(
    'live_order_choose_zelle',
    buyerArgs(input) as unknown as Fns['live_order_choose_zelle']['Args'],
  )
  if (error || !data?.[0]) {
    if (error) console.warn('[live.zelle] refused', error.message)
    if (error?.message.includes('zelle_off')) return { ok: false, error: 'zelle_off' }
    return { ok: false, error: buyerError(error?.message) }
  }
  return { ok: true }
}

function buyerArgs(input: LiveCheckoutInput) {
  return {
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
  }
}

function buyerError(message: string | undefined): LiveCheckoutError {
  const m = message ?? ''
  if (m.includes('order_not_pending') || m.includes('checkout_in_progress')) return 'order_not_pending'
  return orderError(m)
}

/**
 * Before the buyer pays again (card or Zelle): an earlier Checkout session is
 * made unpayable FIRST (expired at Stripe) and only then forgotten — so no
 * payment can land on a session the order no longer knows. A session Stripe
 * says is complete means the payment is on its way: nothing is changed.
 */
async function closeEarlierSession(input: {
  tenantId: string
  token: string
}): Promise<{ ok: true } | { ok: false; error: LiveCheckoutError }> {
  const admin = createAdminClient()
  const { data: o } = await admin
    .from('online_orders')
    .select('id, source, status, stripe_session_id')
    .eq('tenant_id', input.tenantId)
    .eq('public_token', input.token)
    .maybeSingle()
  if (!o || o.source !== 'live' || o.status !== 'pending_payment') return { ok: false, error: 'order_not_pending' }
  if (!o.stripe_session_id) return { ok: true }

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
  return { ok: true }
}

export type ShopZelle = { recipient: string; name: string | null }

/** The shop's Zelle (Settings → Online store, patches/0170), or null when not offered. */
export async function loadShopZelle(tenantId: string): Promise<ShopZelle | null> {
  const { data } = await createAdminClient()
    .from('settings')
    .select('zelle_recipient, zelle_name')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  const recipient = data?.zelle_recipient?.trim()
  return recipient ? { recipient, name: data?.zelle_name?.trim() || null } : null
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
  /** The buyer filled the pay page (contact + pickup / shipping): the total includes tax. */
  buyerReady: boolean
  /** 'zelle' = the buyer chose Zelle and the shop waits for the transfer (patches/0170). */
  paymentChoice: 'zelle' | null
  /** The layaway this hold became (patches/0170). */
  layaway: { id: string; number: string } | null
  items: Array<{ sku: string; description: string; price: number; layawayAllowed: boolean }>
}

/** Live holds of the last `days` days, newest first (staff screen). */
export async function loadLiveHolds(tenantId: string, days = 14): Promise<LiveHoldRow[]> {
  return queryLiveHolds(tenantId, { since: new Date(Date.now() - days * 86_400_000).toISOString() })
}

/** One live hold of this shop, as the staff screen shows it, or null. */
export async function loadLiveHold(tenantId: string, orderId: string): Promise<LiveHoldRow | null> {
  return (await queryLiveHolds(tenantId, { orderId }))[0] ?? null
}

/**
 * What a live pay-link message says about the SHOP (livePayLinkMessage):
 * its name, the online store link when public, Zelle, and the default
 * layaway term. The Live sale page and the Twilio send both read it here.
 */
export async function loadLiveShareShop(tenantId: string): Promise<{
  shopName: string
  storeUrl: string | null
  zelleOn: boolean
  term: { downPct: string; days: number } | null
}> {
  const admin = createAdminClient()
  const [{ data: t }, zelle, terms] = await Promise.all([
    admin
      .from('tenants')
      .select('name, dba, public_slug, public_landing_enabled, public_catalog_enabled')
      .eq('id', tenantId)
      .maybeSingle(),
    loadShopZelle(tenantId),
    loadLayawayTerms(admin, tenantId, { activeOnly: true }),
  ])
  const term = initialLayawayTerm(terms)
  return {
    shopName: t ? t.dba?.trim() || t.name : '',
    storeUrl:
      t?.public_slug && t.public_landing_enabled && t.public_catalog_enabled
        ? `${appBaseUrl()}/s/${t.public_slug}/catalog`
        : null,
    zelleOn: zelle !== null,
    term: term ? { downPct: fractionToPercent(term.down_payment_pct), days: term.term_days } : null,
  }
}

async function queryLiveHolds(tenantId: string, only: { since: string } | { orderId: string }): Promise<LiveHoldRow[]> {
  const admin = createAdminClient()
  let q = admin
    .from('online_orders')
    .select('id, order_number, live_handle, status, stripe_session_id, contact_name, contact_email, fulfillment, payment_choice, total, expires_at, created_at, paid_at, public_token, layaway:layaways(id, layaway_number)')
    .eq('tenant_id', tenantId)
    .eq('source', 'live')
  q = 'orderId' in only ? q.eq('id', only.orderId) : q.gte('created_at', only.since)
  const [{ data: orders }, { data: t }] = await Promise.all([
    q.order('created_at', { ascending: false }).limit(300),
    admin.from('tenants').select('public_slug').eq('id', tenantId).maybeSingle(),
  ])
  const ids = (orders ?? []).map((o) => o.id)
  const { data: items } = ids.length
    ? await admin
        .from('online_order_items')
        .select('order_id, sku, description, unit_price, position, item:inventory_items(layaway_allowed)')
        .in('order_id', ids)
        .order('position')
    : { data: [] }
  const byOrder = new Map<string, LiveHoldRow['items']>()
  for (const i of items ?? []) {
    const list = byOrder.get(i.order_id) ?? []
    list.push({ sku: i.sku, description: i.description, price: Number(i.unit_price), layawayAllowed: i.item?.layaway_allowed === true })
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
    buyerReady: !!o.contact_name && !!o.contact_email && !!o.fulfillment,
    paymentChoice: o.payment_choice === 'zelle' ? 'zelle' : null,
    layaway: o.layaway ? { id: o.layaway.id, number: o.layaway.layaway_number ?? '' } : null,
    items: byOrder.get(o.id) ?? [],
  }))
}
