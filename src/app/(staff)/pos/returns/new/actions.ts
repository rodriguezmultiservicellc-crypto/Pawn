'use server'

import { fillVoidReason } from '@/lib/voids/reason-server'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { returnCreateSchema } from '@/lib/validations/pos'
import { logAudit } from '@/lib/audit'
import { r4, toMoney } from '@/lib/pos/cart'
import {
  computeReturnRefund,
  isReturnableSaleStatus,
  isReturnQtyAllowed,
  returnPermission,
} from '@/lib/pos/returns'
import { randomUUID } from 'node:crypto'
import { checkRefundLines, refundOn, singleRefund } from '@/lib/pos/refund-lines'
import { totalRefundable } from '@/lib/pos/card-refund'
import { loadRefundableCharges } from '@/lib/pos/card-refund-server'
import { createAdminClient } from '@/lib/supabase/admin'
import { recordEarnClawback } from '@/lib/loyalty/events'
import {
  isStoreCreditEnabled,
  issueForReturn as issueStoreCreditForReturn,
} from '@/lib/store-credit/events'
import type { PaymentMethod, SaleStatus } from '@/types/database-aliases'

export type ReturnActionResult = {
  error?: string
  ok?: boolean
  redirectTo?: string
  detail?: string
  /** cardRefundShort: what Stripe can still give back on the card (the screen splits the rest). */
  cardAvailable?: number
}

/**
 * The ways the refund goes back (patches/0211): the `refunds` field (JSON
 * [{method, amount}]) or, from an older screen, one `refund_method` for all
 * of it. Read raw here; checked against the refund once it is known.
 */
function readRefundLines(fd: FormData): unknown {
  const raw = fd.get('refunds')
  if (typeof raw === 'string' && raw.trim() !== '') {
    try {
      return JSON.parse(raw)
    } catch {
      return null
    }
  }
  return undefined
}

type IncomingLine = { sale_item_id: string; quantity: string; restock: boolean }

function readReturnLines(fd: FormData): IncomingLine[] {
  const countRaw = fd.get('items_count')
  const count = Math.max(0, Math.min(200, parseInt(String(countRaw ?? '0'), 10) || 0))
  const out: IncomingLine[] = []
  for (let i = 0; i < count; i++) {
    out.push({
      sale_item_id: String(fd.get(`item_${i}_sale_item_id`) ?? ''),
      quantity: String(fd.get(`item_${i}_quantity`) ?? '0'),
      restock: fd.get(`item_${i}_restock`) === 'on',
    })
  }
  return out
}

export async function createReturnAction(
  formData: FormData,
): Promise<ReturnActionResult> {
  // The reason works like a void's (Settings > General, patches/0208): an
  // empty one becomes "No reason given" when this person may skip it.
  await fillVoidReason(formData)
  const items = readReturnLines(formData)

  const parsed = returnCreateSchema.safeParse({
    sale_id: formData.get('sale_id'),
    reason: formData.get('reason'),
    refund_method: formData.get('refund_method') ?? 'cash',
    items,
  })
  if (!parsed.success) return { error: 'validation_failed' }
  const v = parsed.data

  const ctx = await getCtx()
  if (!ctx) redirect('/login')

  // Resolve the sale to get tenant + verify status.
  const { data: sale } = await ctx.supabase
    .from('sales')
    .select(
      'id, tenant_id, sale_kind, status, subtotal, discount_amount, tax_amount, total, paid_total, returned_total, is_locked, customer_id, legacy_ref',
    )
    .eq('id', v.sale_id)
    .is('deleted_at', null)
    .maybeSingle()
  if (!sale) return { error: 'sale_not_found' }
  // A Lightspeed history sale is returned here too (Eddy, 2026-12-09): its
  // lines point at no inventory (nothing restocks) and its card was never on
  // Stripe (no card part can go back here — the refund screen splits it). A
  // re-import never voids it afterwards: the importer voids only a sale still
  // 'completed'. Its VOID stays in Lightspeed (rule 40).

  // A layaway's return needs what its cancel needs (Eddy, 2026-12-09).
  const { supabase, userId } = await requirePermission(
    sale.tenant_id,
    returnPermission(sale.sale_kind),
  )
  const tenantId = sale.tenant_id

  // Only a sale that was completed — i.e. paid — can be returned against.
  // An open sale has collected nothing; refunding it would mint cash or
  // store credit out of thin air.
  if (!isReturnableSaleStatus(sale.status)) {
    return { error: 'saleNotReturnable' }
  }

  // Pull EVERY live line of the sale: the refund is a share of the whole
  // sale (discounts and tax travel with the goods), and we need all lines
  // to know whether this return takes back the last of it.
  const { data: liveItems, error: itemsErr } = await supabase
    .from('sale_items')
    .select(
      'id, sale_id, inventory_item_id, description, quantity, unit_price, line_total, returned_qty, tax_amount',
    )
    .eq('sale_id', sale.id)
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
  if (itemsErr) return { error: 'generic' }
  type LiveItem = NonNullable<typeof liveItems>[number]
  const liveById = new Map<string, LiveItem>()
  for (const r of liveItems ?? []) liveById.set(r.id, r)

  // Validate quantities. An id that is not a line of THIS sale is refused.
  const requested = new Map<string, number>()
  for (const ln of v.items) {
    const live = liveById.get(ln.sale_item_id)
    if (!live) return { error: 'item_not_found' }
    if (requested.has(ln.sale_item_id)) return { error: 'validation_failed' }
    const remaining = r4(toMoney(live.quantity) - toMoney(live.returned_qty))
    if (ln.quantity > remaining + 0.0001) return { error: 'returnQtyExceeds' }
    if (!isReturnQtyAllowed(ln.quantity, remaining)) return { error: 'returnQtyWhole' }
    requested.set(ln.sale_item_id, ln.quantity)
  }

  // What the customer actually paid for these goods — net of line and cart
  // discounts, plus their tax, capped at what was paid and not yet refunded.
  // See lib/pos/returns.ts.
  const orderedItems = liveItems ?? []
  const refund = computeReturnRefund({
    sale,
    lines: orderedItems.map((it) => ({
      sold_quantity: it.quantity,
      already_returned: it.returned_qty,
      line_total: it.line_total,
      line_tax: it.tax_amount,
      return_quantity: requested.get(it.id) ?? 0,
    })),
  })
  const lineValueById = new Map<string, number>()
  orderedItems.forEach((it, idx) => lineValueById.set(it.id, refund.lineValues[idx]))
  const returnTotal = refund.total
  if (returnTotal <= 0) return { error: 'nothingToRefund' }

  // How it goes back: one way or several (patches/0211), adding up to the
  // refund worked out above — never what the browser added up.
  const rawLines = readRefundLines(formData)
  const checked = checkRefundLines(rawLines === undefined ? singleRefund(v.refund_method, returnTotal) : rawLines, returnTotal)
  if (!checked.ok) return { error: checked.error }
  const refundLines = checked.lines
  const storeCreditAmount = refundOn(refundLines, 'store_credit')
  const cardAmount = refundOn(refundLines, 'card')

  // Refunding to store credit needs someone to credit, and the module has
  // to be on. Checked BEFORE the return row is written — a return that
  // records a store-credit refund but issues none is money the customer
  // never gets back.
  if (storeCreditAmount > 0) {
    if (!sale.customer_id) return { error: 'store_credit_no_customer' }
    if (!(await isStoreCreditEnabled(createAdminClient(), tenantId))) {
      return { error: 'store_credit_disabled' }
    }
  }

  // ── The card part: checked now, sent at the end of the day ─────────────
  // (patches/0212; Eddy, 2026-12-09: "leave it to the end of the day in case
  // we need to cancel the return"). Only reader (Stripe) charges are
  // refunded by Sol; what is left on each is what Stripe says NOW, so a
  // refund Stripe cannot cover is split on the screen before anything is
  // written. The hourly job sends it after the shop's day ends; undoing the
  // return before then cancels it. A sale paid on the card machine (0085)
  // has nothing for Stripe to refund: that refund is done on the machine.
  const returnId = randomUUID()
  let cardScheduled = false
  let cardManual = false
  if (cardAmount > 0) {
    const loaded = await loadRefundableCharges(supabase, tenantId, sale.id)
    if (!loaded.ok) return { error: 'cardRefundFailed', detail: loaded.error }
    // Stripe still counts a card refund that is waiting for tonight as
    // refundable: take those off, or two returns could promise the same money.
    const { data: waiting, error: waitErr } = await createAdminClient()
      .from('return_card_refunds')
      .select('amount')
      .eq('tenant_id', tenantId)
      .eq('sale_id', sale.id)
      .in('status', ['scheduled', 'sending'])
    if (waitErr) return { error: 'cardRefundFailed', detail: waitErr.message }
    const promised = (waiting ?? []).reduce((s, w) => r4(s + toMoney(w.amount)), 0)
    const stripeLeft = totalRefundable(loaded.charges)
    const available = Math.max(0, r4(stripeLeft - promised))
    if (stripeLeft <= 0 && refundLines.length === 1) {
      cardManual = true
    } else {
      // Stripe cannot give all of it back: the screen splits the rest.
      if (cardAmount > available + 0.0001) return { error: 'cardRefundShort', detail: available.toFixed(2), cardAvailable: available }
      cardScheduled = true
    }
  }
  const refundedTotal = refundLines.reduce((s, l) => r4(s + l.amount), 0)

  // Insert returns row.
  const { data: ret, error: retErr } = await supabase
    .from('returns')
    .insert({
      id: returnId,
      tenant_id: tenantId,
      sale_id: sale.id,
      status: 'issued',
      reason: v.reason,
      subtotal: refund.subtotal,
      tax_amount: refund.tax,
      total: returnTotal,
      refunded_total: refundedTotal,
      // The first way; the money is read from `refunds` (patches/0211).
      refund_method: refundLines[0].method as PaymentMethod,
      refunds: refundLines,
      refunded_at: new Date().toISOString(),
      performed_by: userId,
      created_by: userId,
    })
    .select('id, return_number')
    .single()
  if (retErr || !ret) {
    // Keep the detail in the log (a card refund may already have gone out
    // above); the screen shows its generic message either way.
    console.error('[pos.return] return insert failed', sale.id, retErr?.message)
    return { error: 'generic' }
  }

  // The card part waits for the end of the shop's day (send_after is set by
  // the database from the shop's timezone). return_card_refunds has no
  // policy: service role, after the permission check above.
  if (cardScheduled) {
    const { error: schedErr } = await createAdminClient()
      .from('return_card_refunds')
      .insert({ tenant_id: tenantId, return_id: ret.id, sale_id: sale.id, amount: cardAmount, created_by: userId })
    if (schedErr) {
      // The return is written but its card part is not waiting anywhere:
      // say so loudly — staff refund it by hand.
      console.error('[pos.return] card refund not scheduled', ret.id, schedErr.message)
      await logAudit({
        tenantId,
        userId,
        action: 'stripe_payment_needs_refund',
        tableName: 'returns',
        recordId: ret.id,
        changes: { at: 'return_card_schedule', amount: cardAmount, error: schedErr.message },
      })
    }
  }

  // Insert return_items + bump sale_items.returned_qty + restock as needed.
  for (const ln of v.items) {
    const live = liveById.get(ln.sale_item_id)
    if (!live) continue
    // Net value of what came back on this line (discounts applied).
    const lineTotal = lineValueById.get(ln.sale_item_id) ?? 0
    await supabase.from('return_items').insert({
      return_id: ret.id,
      tenant_id: tenantId,
      sale_item_id: ln.sale_item_id,
      quantity: ln.quantity,
      unit_price: toMoney(live.unit_price),
      line_total: lineTotal,
      restock: ln.restock,
    })
    const newReturnedQty = r4(toMoney(live.returned_qty) + ln.quantity)
    await supabase
      .from('sale_items')
      .update({ returned_qty: newReturnedQty })
      .eq('id', ln.sale_item_id)
      .eq('tenant_id', tenantId)
    if (ln.restock && live.inventory_item_id) {
      await supabase
        .from('inventory_items')
        .update({ status: 'available', updated_by: userId })
        .eq('id', live.inventory_item_id)
        .eq('tenant_id', tenantId)
        .in('status', ['sold', 'held'])
    }
  }

  // Roll up sale.returned_total + status.
  const newReturned = r4(toMoney(sale.returned_total) + returnTotal)
  let newStatus: SaleStatus = sale.status as SaleStatus
  if (refund.isFinal || newReturned >= toMoney(sale.total) - 0.0001) {
    newStatus = 'fully_returned'
  } else if (newReturned > 0) newStatus = 'partial_returned'
  await supabase
    .from('sales')
    .update({ returned_total: newReturned, status: newStatus, updated_by: userId })
    .eq('id', sale.id)
    .eq('tenant_id', tenantId)

  // Refund issued as store credit: write the ledger row. Idempotent per
  // return id, so a double-submitted form cannot credit twice.
  if (storeCreditAmount > 0 && sale.customer_id) {
    const issued = await issueStoreCreditForReturn({
      admin: createAdminClient(),
      tenantId,
      customerId: sale.customer_id,
      returnId: ret.id,
      amount: storeCreditAmount,
      performedBy: userId,
    })
    if (issued.ok === false) {
      // The return and the restock already landed. Say so plainly rather
      // than pretending the refund went out — staff need to issue the
      // credit by hand from the customer's panel.
      console.error('[pos.return] store credit issue failed', issued.error)
      return {
        error: 'store_credit_issue_failed',
        redirectTo: `/pos/sales/${sale.id}`,
      }
    }
    revalidatePath(`/customers/${sale.customer_id}`)
  }

  await logAudit({
    tenantId,
    userId,
    action: 'return_create',
    tableName: 'returns',
    recordId: ret.id,
    changes: {
      return_number: ret.return_number,
      sale_id: sale.id,
      total: returnTotal,
      refund_method: refundLines[0].method,
      refunds: refundLines,
      item_count: v.items.length,
      card_refund_scheduled: cardScheduled ? cardAmount : null,
      card_refund_manual: cardManual || null,
    },
  })

  // ── Loyalty clawback proportional to returned subtotal (gated) ─────────
  if (sale.customer_id) {
    const admin = createAdminClient()
    const { data: settings } = await admin
      .from('settings')
      .select('loyalty_enabled, loyalty_earn_rate_retail')
      .eq('tenant_id', tenantId)
      .maybeSingle()
    if (settings?.loyalty_enabled) {
      // Points were earned on the sale's subtotal (before the cart
      // discount), so the clawback uses the same basis.
      const pointsToClaw = Math.floor(
        refund.merchandise * Number(settings.loyalty_earn_rate_retail),
      )
      if (pointsToClaw > 0) {
        await recordEarnClawback({
          admin,
          tenantId,
          customerId: sale.customer_id,
          sourceKind: 'return',
          sourceId: ret.id,
          pointsToClaw,
          reason: 'sale_returned',
        })
      }
    }
  }

  revalidatePath(`/pos/sales/${sale.id}`)
  revalidatePath('/sessions')
  return { ok: true, redirectTo: `/pos/sales/${sale.id}` }
}
