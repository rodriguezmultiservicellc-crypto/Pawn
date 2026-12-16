'use server'

import { revalidatePath } from 'next/cache'
import { customerAlertGate, markOverrideUsed } from '@/lib/customers/alerts-server'
import { autoAssignSalesperson } from '@/lib/clienteling/assign-server'
import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { resolveScan } from '@/lib/labels/resolve'
import { counterContext } from '@/app/(staff)/pos/sales/new/sale-core'
import { liveHoldSchema, type LiveHoldError, type LiveHoldInput } from '@/lib/store/live'
import { holdLiveItem, loadLiveHold, loadLiveShareShop } from '@/lib/store/live-orders'
import { holdLayawayOk, livePayLinkMessage, sharePhoneDigits } from '@/lib/store/live-share'
import { dispatchLiveOrderText } from '@/lib/comms/dispatch'
import { formatMoney } from '@/lib/format/money'
import { closeOrderCheckoutSession, releaseOrder } from '@/lib/store/orders'
import { recordZelleReceived } from '@/lib/store/zelle-server'
import { z } from 'zod'
import { afterSaleCompleted, posErrorKey, saleMoneyError } from '@/lib/pos/money'
import { LAYAWAY_SCHEDULE_KINDS } from '@/lib/pos/layaway-terms'
import { envelopeNumberSchema } from '@/lib/validations/envelope'
import { setNewLayawayEnvelope } from '@/lib/envelope/save'
import { planTenders } from '@/lib/pos/tenders'
import type { RpcTenderLine } from '@/lib/pos/money-types'
import type { Database } from '@/types/database'

async function guard() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const { supabase, userId } = await requirePermission(ctx.tenantId, 'pos.sell')
  return { tenantId: ctx.tenantId, userId, supabase }
}

export type LiveItem = {
  id: string
  sku: string
  description: string
  listPrice: number | null
  /** Sellable now: available and not held for an order. */
  available: boolean
  status: string
  reserved: boolean
}

/** A scanned / typed tag → the piece (any status, so the clerk sees why not). */
export async function lookupLiveItemAction(code: string): Promise<{ ok: true; item: LiveItem } | { ok: false; error: 'not_found' }> {
  const { tenantId, supabase } = await guard()
  const hit = await resolveScan(supabase, tenantId, code.slice(0, 80))
  if (hit.kind !== 'inventory') return { ok: false, error: 'not_found' }
  const { data: row } = await supabase
    .from('inventory_items')
    .select('reserved_order_id')
    .eq('tenant_id', tenantId)
    .eq('id', hit.id)
    .maybeSingle()
  const reserved = !!row?.reserved_order_id
  return {
    ok: true,
    item: {
      id: hit.id,
      sku: hit.sku,
      description: hit.description,
      listPrice: hit.list_price,
      available: hit.status === 'available' && !reserved,
      status: hit.status,
      reserved,
    },
  }
}

export async function holdLiveItemAction(
  input: LiveHoldInput,
): Promise<{ ok: true; orderNumber: string; joined: boolean; handle: string } | { ok: false; error: LiveHoldError }> {
  const { tenantId, userId } = await guard()
  const parsed = liveHoldSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues.some((i) => i.path[0] === 'handle') ? 'bad_handle' : 'generic' }
  }
  const v = parsed.data
  const r = await holdLiveItem({ tenantId, userId, itemId: v.itemId, handle: v.handle, price: v.price })
  if (!r.ok) return r
  await logAudit({
    tenantId,
    userId,
    action: 'live_hold',
    tableName: 'online_orders',
    recordId: r.orderId,
    changes: { order_number: r.orderNumber, handle: v.handle, inventory_item_id: v.itemId, price: v.price, joined: r.joined },
  })
  revalidatePath('/pos/live')
  return { ok: true, orderNumber: r.orderNumber, joined: r.joined, handle: v.handle }
}

/**
 * Give the pieces of an unpaid live hold back to stock. If the buyer has a
 * Checkout session open it is expired at Stripe FIRST (never release with a
 * payable session left behind); a session Stripe says is paid, or that
 * Stripe cannot be asked about, leaves the hold as it is.
 */
export async function releaseLiveHoldAction(orderId: string): Promise<{ ok: boolean }> {
  const { tenantId, userId } = await guard()
  const { data: o } = await createAdminClient()
    .from('online_orders')
    .select('id, source, status')
    .eq('tenant_id', tenantId)
    .eq('id', orderId)
    .maybeSingle()
  if (!o || o.source !== 'live' || o.status !== 'pending_payment') return { ok: false }
  if ((await closeOrderCheckoutSession(tenantId, o.id)) !== 'closed') {
    revalidatePath('/pos/live')
    return { ok: false }
  }
  const ok = await releaseOrder(tenantId, o.id, 'cancelled')
  if (ok) {
    await logAudit({
      tenantId,
      userId,
      action: 'online_order_release',
      tableName: 'online_orders',
      recordId: o.id,
      changes: { via: 'live_sale', reason: 'released_by_staff' },
    })
  }
  revalidatePath('/pos/live')
  return { ok }
}

// ── Text the pay link through Twilio (patches/0199) ───────────────────────

export type LiveTextError =
  | 'consent_required'
  | 'bad_phone'
  | 'order_not_pending'
  | 'no_link'
  | 'opted_out'
  | 'not_configured'
  | 'generic'

/**
 * Text a live hold's pay link from Sol Jewelry Suite's Twilio number. The clerk must
 * tick "the buyer asked us to text the pay link to this number": that yes is
 * written FIRST (live_text_consents — who, when, the number), then the
 * message the SERVER builds for this hold (livePayLinkMessage) goes out
 * through dispatchLiveOrderText. Permission: pos.sell (whoever runs the
 * live sale). The browser sends only the order, the number and the tick.
 */
export async function textLivePayLinkAction(
  orderId: string,
  phone: string,
  buyerAsked: boolean,
): Promise<{ ok: true } | { ok: false; error: LiveTextError }> {
  const { tenantId, userId } = await guard()
  if (buyerAsked !== true) return { ok: false, error: 'consent_required' }
  const digits = sharePhoneDigits(String(phone ?? '').slice(0, 40))
  if (!digits) return { ok: false, error: 'bad_phone' }

  const hold = await loadLiveHold(tenantId, String(orderId ?? ''))
  if (!hold || hold.status !== 'pending_payment') return { ok: false, error: 'order_not_pending' }
  if (!hold.link) return { ok: false, error: 'no_link' }
  const shop = await loadLiveShareShop(tenantId)
  const body = livePayLinkMessage({
    shopName: shop.shopName,
    orderNumber: hold.orderNumber,
    total: formatMoney(hold.total),
    link: hold.link,
    zelleOn: shop.zelleOn,
    layawayOk: holdLayawayOk(hold.items),
    term: shop.term,
    storeUrl: shop.storeUrl,
  })

  // The buyer's yes, recorded before anything is sent.
  const { data: consent, error: consentErr } = await createAdminClient()
    .from('live_text_consents')
    .insert({ tenant_id: tenantId, online_order_id: hold.id, phone_digits: digits, created_by: userId })
    .select('id')
    .single()
  if (consentErr || !consent) {
    console.error('[live.text] consent', consentErr?.message)
    return { ok: false, error: 'generic' }
  }

  const sent = await dispatchLiveOrderText({ tenantId, orderId: hold.id, consentId: consent.id, body })
  await logAudit({
    tenantId,
    userId,
    action: 'live_text_pay_link',
    tableName: 'online_orders',
    recordId: hold.id,
    changes: {
      order_number: hold.orderNumber,
      consent_id: consent.id,
      // The last 4 only: the number itself is in live_text_consents.
      phone_last4: digits.slice(-4),
      sent: sent.ok,
      message_log_id: sent.ok ? sent.messageLogId : null,
      reason: sent.ok ? null : sent.reason,
    },
  })
  if (sent.ok) return { ok: true }
  if (sent.reason === 'opted_out' || sent.reason === 'not_configured') return { ok: false, error: sent.reason }
  return { ok: false, error: 'generic' }
}

// ── Zelle received / turned into a layaway (patches/0170) ─────────────────

export type LiveFinishError =
  | 'order_not_pending'
  | 'buyer_info_missing'
  | 'checkout_in_progress'
  | 'item_unavailable'
  | 'layaway_not_allowed'
  | 'generic'

function liveFinishError(message: string | undefined): LiveFinishError {
  const m = message ?? ''
  for (const k of ['order_not_pending', 'buyer_info_missing', 'checkout_in_progress', 'item_unavailable', 'layaway_not_allowed'] as const) {
    if (m.includes(k)) return k
  }
  return 'generic'
}

/** The winner's Zelle arrived — recordZelleReceived (lib/store/zelle-server). */
export async function zelleReceivedAction(
  orderId: string,
  reference: string,
): Promise<{ ok: true } | { ok: false; error: LiveFinishError }> {
  const { tenantId, userId } = await guard()
  const r = await recordZelleReceived({ tenantId, userId, orderId, reference })
  revalidatePath('/pos/live')
  revalidatePath('/pos/online-orders')
  return r
}

const toLayawaySchema = z.object({
  orderId: z.uuid(),
  customerId: z.uuid(),
  schedule_kind: z.enum(LAYAWAY_SCHEDULE_KINDS),
  down_payment: z.coerce.number().min(0).max(1_000_000),
  down_payment_method: z.enum(['cash', 'card', 'check', 'transfer', 'other']),
  first_payment_due: z.iso.date(),
  final_due_date: z.iso.date(),
  cancellation_fee_pct: z.coerce.number().min(0).max(1),
  layaway_term_id: z.uuid().nullable(),
  // Every layaway opens with an envelope number (patches/0188).
  tracking_number: envelopeNumberSchema,
  // The down payment as tenders (types, card slip, Split — patches/0198).
  down_tenders: z.string().max(8000).nullish(),
})

/**
 * The hold becomes a layaway for a customer the clerk picked — one database
 * transaction (live_order_to_layaway → layaway_create), on the open register
 * like any layaway, at the prices the pieces were held at, shop tax.
 */
export async function liveToLayawayAction(
  input: z.input<typeof toLayawaySchema>,
): Promise<{ ok: true; layawayId: string } | { ok: false; error: string }> {
  const c = await counterContext()
  if (!c.ok) return { ok: false, error: c.error }
  const v = toLayawaySchema.safeParse(input)
  if (!v.success) return { ok: false, error: 'generic' }
  const d = v.data
  if (!d.tracking_number) return { ok: false, error: 'envelopeRequired' }
  const { tenantId, userId, registerSessionId } = c.c

  // Customer alerts (patches/0222): a blocking alert or the ban is refused
  // unless someone allowed to override approved it on the picker's popup.
  const alertGate = await customerAlertGate({ tenantId, customerId: d.customerId, kind: 'layaway', userId })
  if (!alertGate.ok) return { ok: false, error: alertGate.error }

  const admin = createAdminClient()
  // A down payment of tenders (patches/0198): planned against the down
  // payment, which they must cover exactly (cash beyond it is change).
  let downLines: RpcTenderLine[] | null = null
  if (d.down_tenders && d.down_payment > 0) {
    const planned = planTenders(d.down_tenders, d.down_payment)
    if (!planned.ok) return { ok: false, error: planned.error }
    if (planned.plan.remaining > 0) return { ok: false, error: 'balanceRemaining' }
    downLines = planned.plan.lines
  }
  const { data, error } = downLines
    ? await admin.rpc('live_order_to_layaway_tenders', {
        p_tenant_id: tenantId,
        p_user_id: userId,
        p_register_session_id: registerSessionId,
        p_order_id: d.orderId,
        p_customer_id: d.customerId,
        p_schedule_kind: d.schedule_kind,
        p_first_payment_due: d.first_payment_due,
        p_final_due_date: d.final_due_date,
        p_cancellation_fee: d.cancellation_fee_pct,
        p_down_lines: downLines as unknown as Database['public']['Functions']['live_order_to_layaway_tenders']['Args']['p_down_lines'],
      })
    : await admin.rpc('live_order_to_layaway', {
        p_tenant_id: tenantId,
        p_user_id: userId,
        p_register_session_id: registerSessionId,
        p_order_id: d.orderId,
        p_customer_id: d.customerId,
        p_schedule_kind: d.schedule_kind,
        p_down_payment: d.down_payment,
        p_down_method: d.down_payment_method,
        p_first_payment_due: d.first_payment_due,
        p_final_due_date: d.final_due_date,
        p_cancellation_fee: d.cancellation_fee_pct,
      })
  const row = data?.[0]
  if (error || !row) {
    const live = liveFinishError(error?.message)
    return { ok: false, error: live !== 'generic' ? live : posErrorKey(saleMoneyError(error?.message)) }
  }

  await markOverrideUsed(tenantId, alertGate.overrideId, row.o_layaway_id)
  // Sales CRM: a customer nobody has becomes this clerk's (never fails the layaway).
  await autoAssignSalesperson({ tenantId, customerId: d.customerId, userId, how: 'auto_layaway' })

  const envelope = await setNewLayawayEnvelope({
    supabase: admin,
    tenantId,
    layawayId: row.o_layaway_id,
    userId,
    envelope: d.tracking_number,
  })

  await logAudit({
    tenantId,
    userId,
    action: 'layaway_create',
    tableName: 'layaways',
    recordId: row.o_layaway_id,
    changes: {
      via: 'live_sale',
      online_order_id: d.orderId,
      layaway_number: row.o_layaway_number,
      sale_id: row.o_sale_id,
      total_due: row.o_total,
      down_payment: d.down_payment,
      ...(downLines ? { down_tenders: downLines.map((l) => ({ method: l.method, amount: l.amount, type_id: l.type_id, reference: l.reference })) } : {}),
      schedule_kind: d.schedule_kind,
      first_payment_due: d.first_payment_due,
      final_due_date: d.final_due_date,
      cancellation_fee_pct: d.cancellation_fee_pct,
      layaway_term_id: d.layaway_term_id,
      completed: row.o_completed,
      ...(envelope ? { tracking_number: envelope } : {}),
    },
  })
  if (row.o_completed) await afterSaleCompleted({ tenantId, saleId: row.o_sale_id })
  revalidatePath('/pos/live')
  revalidatePath('/pos/layaways')
  return { ok: true, layawayId: row.o_layaway_id }
}
