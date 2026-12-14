import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import LayawayDetailContent, {
  type LayawayDetailItem,
  type LayawayRemoval,
  type LayawayDetailPayment,
  type LayawayDetailView,
} from './content'
import { toMoney } from '@/lib/pos/cart'
import { signItemPhotos } from '@/lib/inventory/photos-server'
import { TransactionMessages } from '@/components/comms/TransactionMessages'
import { paymentVoidStates } from '@/lib/pos/layaway-payment-void'
import { createAdminClient } from '@/lib/supabase/admin'
import { livePublicToken } from '@/lib/pawn/public-link-server'
import { layawayTrackingUrl } from '@/lib/pos/layaway-public'
import { counterReaderView } from '@/lib/pos/reader-server'
import { loadPaymentTypes, paymentTypeNames } from '@/lib/pos/payment-types-server'
import { isStoreCreditEnabled } from '@/lib/store-credit/events'
import { todayInTimezone } from '@/lib/jurisdictions/rules'
import { RecordNotes } from '@/components/notes/RecordNotes'
import { SaleReturns } from '@/components/pos/SaleReturns'
import { lightspeedReceiptOf } from '@/lib/imports/lightspeed-sales'
import { cancellationSummary, downPaymentId, lastPaymentAt, layawayItemMath, layawayStatusView } from '@/lib/pos/layaway-detail'
import type {
  LayawayScheduleKind,
  LayawayStatus,
  PaymentMethod,
} from '@/types/database-aliases'

type Params = Promise<{ id: string }>
type SearchParams = Promise<{ print?: string }>

export default async function LayawayDetailPage(props: {
  params: Params
  searchParams: SearchParams
}) {
  const { id } = await props.params
  // ?print=1 — just created at the counter: ask to print right away.
  const autoPrint = (await props.searchParams).print === '1'
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')

  const { data: lay } = await ctx.supabase
    .from('layaways')
    .select(
      `id, tenant_id, sale_id, layaway_number, customer_id, status,
       total_due, paid_total, balance_remaining, schedule_kind,
       down_payment, first_payment_due, final_due_date,
       cancellation_fee_pct, cancelled_at, completed_at, notes, created_at,
       tracking_number,
       sale:sales(sale_number, status, legacy_ref, discount_amount, tax_amount, tax_rate, tax_breakdown, tax_exempt, total),
       customer:customers(id, first_name, last_name, phone, email, text_consent)`,
    )
    .eq('id', id)
    .eq('tenant_id', ctx.tenantId)
    .is('deleted_at', null)
    .maybeSingle()
  if (!lay) redirect('/pos/layaways')

  const { data: tenant } = await ctx.supabase
    .from('tenants')
    .select('has_retail, timezone')
    .eq('id', lay.tenant_id)
    .maybeSingle()
  if (!tenant?.has_retail) redirect('/dashboard')
  // "Next payment due" / days late are counted on the SHOP's day (rule 18).
  const today = todayInTimezone(tenant.timezone ?? 'America/New_York')

  const [{ data: itemRows }, { data: payRows }] = await Promise.all([
    ctx.supabase
      .from('sale_items')
      .select(
        'id, inventory_item_id, description, quantity, unit_price, line_total, line_discount, position, returned_qty',
      )
      .eq('sale_id', lay.sale_id)
      .is('deleted_at', null)
      .order('position', { ascending: true }),
    ctx.supabase
      .from('layaway_payments')
      .select(
        'id, amount, payment_method, card_present_status, notes, occurred_at, payment_group_id, reverses_payment_id, legacy_ref, stripe_session_id, stripe_payment_intent_id, moved_layaway_id, payment_type_id, payment_reference',
      )
      .eq('layaway_id', lay.id)
      .is('deleted_at', null)
      .order('occurred_at', { ascending: false }),
  ])

  // The held pieces' photos, as they are on their inventory records (view
  // only here). A free-text line has none.
  const photosById = await signItemPhotos(
    ctx.supabase,
    lay.tenant_id,
    [...new Set((itemRows ?? []).map((it) => it.inventory_item_id).filter((x): x is string => !!x))],
  )

  const items: LayawayDetailItem[] = (itemRows ?? []).map((it) => ({
    id: it.id,
    inventory_item_id: it.inventory_item_id,
    description: it.description,
    quantity: Number(it.quantity),
    unit_price: Number(it.unit_price),
    line_total: Number(it.line_total ?? 0),
    line_discount: Number(it.line_discount ?? 0),
    returned_qty: Number(it.returned_qty ?? 0),
    photoUrls: it.inventory_item_id ? photosById.get(it.inventory_item_id) ?? [] : [],
  }))

  // Voiding (patches/0164): which rows may be voided, and for a payment made
  // together with other layaways, which ones (to offer voiding the visit).
  const voidStates = paymentVoidStates(
    (payRows ?? []).map((p) => ({
      id: p.id,
      amount: Number(p.amount),
      reverses_payment_id: p.reverses_payment_id,
      legacy_ref: p.legacy_ref,
      // Online = a Checkout session (refund it in Stripe). A card-reader
      // payment has only a PaymentIntent and IS voidable (patches/0239).
      online: !!p.stripe_session_id,
      moved: p.payment_method === 'layaway_credit',
    })),
    // A paid-off layaway too: the void reopens it (patches/0205).
    lay.status === 'active' || lay.status === 'completed',
  )
  const groupIds = [...new Set((payRows ?? []).map((p) => p.payment_group_id).filter((g): g is string => !!g))]
  const { data: siblings } = groupIds.length
    ? await ctx.supabase
        .from('layaway_payments')
        .select('payment_group_id, layaway:layaways!layaway_id(layaway_number)')
        .eq('tenant_id', lay.tenant_id)
        .in('payment_group_id', groupIds)
        .neq('layaway_id', lay.id)
        .gt('amount', 0)
    : { data: [] }
  const occurredById = new Map((payRows ?? []).map((p) => [p.id, p.occurred_at]))

  const typeNames = (payRows ?? []).some((p) => p.payment_type_id) ? await paymentTypeNames(lay.tenant_id) : new Map<string, string>()
  const payments: LayawayDetailPayment[] = (payRows ?? []).map((p) => ({
    id: p.id,
    type_name: p.payment_type_id ? (typeNames.get(p.payment_type_id) ?? null) : null,
    reference: p.payment_reference ?? null,
    amount: Number(p.amount),
    payment_method: p.payment_method as PaymentMethod,
    notes: p.notes,
    occurred_at: p.occurred_at,
    payment_group_id: p.payment_group_id,
    moved_layaway_id: p.moved_layaway_id,
    voided: voidStates.get(p.id)?.voided ?? false,
    voidable: voidStates.get(p.id)?.voidable ?? false,
    reader: !p.stripe_session_id && !!p.stripe_payment_intent_id,
    reverses_occurred_at: p.reverses_payment_id ? occurredById.get(p.reverses_payment_id) ?? null : null,
    paid_with: (siblings ?? [])
      .filter((s) => s.payment_group_id === p.payment_group_id)
      .map((s) => (s.layaway as unknown as { layaway_number: string | null } | null)?.layaway_number ?? '')
      .filter(Boolean),
  }))
  // The customer page link (patches/0166). Its table has no staff policy:
  // read with the service role for this shop's own layaway only.
  const customerLink = layawayTrackingUrl(await livePublicToken(createAdminClient(), 'layaway', lay.tenant_id, lay.id))

  const canVoid = ctx.can('pos.layaway_void_payment')

  // Items taken off while it was open (patches/0210). The table has no staff
  // policy: read with the service role for this shop's own layaway only. The
  // lines are soft-deleted from the sale, so read them by id.
  const { data: removalRows } = await createAdminClient()
    .from('layaway_item_removals')
    .select('id, sale_item_ids, refund, refund_method, created_at')
    .eq('tenant_id', lay.tenant_id)
    .eq('layaway_id', lay.id)
    .order('created_at', { ascending: true })
  const removedIds = (removalRows ?? []).flatMap((r) => r.sale_item_ids)
  const { data: removedLines } = removedIds.length
    ? await ctx.supabase
        .from('sale_items')
        .select('id, description, quantity, line_total')
        .eq('sale_id', lay.sale_id)
        .in('id', removedIds)
    : { data: [] }
  const removals: LayawayRemoval[] = (removalRows ?? []).map((r) => ({
    id: r.id,
    at: r.created_at,
    refund: toMoney(r.refund),
    refund_method: r.refund_method,
    lines: r.sale_item_ids.map((sid) => {
      const l = (removedLines ?? []).find((x) => x.id === sid)
      return { description: l?.description ?? '—', quantity: Number(l?.quantity ?? 1), amount: toMoney(l?.line_total) }
    }),
  }))
  const storeCreditOn = !!lay.customer_id && (await isStoreCreditEnabled(createAdminClient(), lay.tenant_id))

  // The customer's OTHER active layaways: where this one's payments can be
  // moved if they cancel it (patches/0193).
  const { data: otherRows } =
    lay.status === 'active' && lay.customer_id
      ? await ctx.supabase
          .from('layaways')
          .select('id, layaway_number, total_due, paid_total')
          .eq('tenant_id', lay.tenant_id)
          .eq('customer_id', lay.customer_id)
          .eq('status', 'active')
          .is('deleted_at', null)
          .neq('id', lay.id)
          .order('created_at', { ascending: false })
      : { data: [] }
  const otherLayaways = (otherRows ?? []).map((o) => ({
    id: o.id,
    number: o.layaway_number ?? '',
    balance: Math.max(0, Math.round((Number(o.total_due) - Number(o.paid_total)) * 100) / 100),
  }))

  // Cancel → store credit (patches/0204): only with a customer and the module
  // on. `settings` is owner-only through RLS (rule 53): read with the service
  // role, this shop's row only.
  const canCredit = lay.status === 'active' && storeCreditOn

  const c = (lay as unknown as {
    customer: {
      id: string
      first_name: string
      last_name: string
      phone: string | null
      email: string | null
      text_consent: string | null
    } | null
  }).customer
  const sale = lay.sale as unknown as {
    sale_number: string | null
    status: string | null
    legacy_ref: string | null
    discount_amount: number | string | null
    tax_amount: number | string | null
    tax_rate: number | string | null
    tax_breakdown: unknown
    tax_exempt: boolean | null
    total: number | string | null
  } | null

  // The status block, the item math and where a cancelled layaway's money
  // went: all from what was stored (src/lib/pos/layaway-detail.ts).
  const statusView = layawayStatusView(
    {
      status: lay.status,
      total_due: toMoney(lay.total_due),
      paid_total: toMoney(lay.paid_total),
      down_payment: toMoney(lay.down_payment),
      schedule_kind: lay.schedule_kind,
      first_payment_due: lay.first_payment_due,
      final_due_date: lay.final_due_date,
      cancelled_at: lay.cancelled_at,
    },
    lastPaymentAt(payments),
    today,
  )
  const itemMath = layawayItemMath(items, {
    discount_amount: toMoney(sale?.discount_amount),
    tax_amount: toMoney(sale?.tax_amount),
    tax_rate: sale?.tax_rate == null ? null : Number(sale.tax_rate),
    tax_breakdown: sale?.tax_breakdown ?? null,
    tax_exempt: !!sale?.tax_exempt,
    total: sale?.total == null ? toMoney(lay.total_due) : toMoney(sale.total),
  })
  const cancellation =
    lay.status === 'cancelled'
      ? cancellationSummary(payments.map((p) => ({ ...p, reverses: p.reverses_occurred_at != null })), toMoney(lay.paid_total))
      : null
  const downId = downPaymentId(payments, toMoney(lay.down_payment))
  const consent = (['yes', 'no'].includes(c?.text_consent ?? '') ? c!.text_consent : 'not_asked') as 'yes' | 'no' | 'not_asked'

  const view: LayawayDetailView = {
    id: lay.id,
    tenant_id: lay.tenant_id,
    sale_id: lay.sale_id,
    layaway_number: lay.layaway_number ?? '',
    tracking_number: lay.tracking_number,
    sale_number: lay.sale?.sale_number ?? null,
    // A layaway moved from Lightspeed keeps that receipt's number (rule 40).
    lightspeed_receipt: lightspeedReceiptOf(lay.sale?.legacy_ref)?.receipt ?? null,
    status: lay.status as LayawayStatus,
    customer_id: lay.customer_id,
    customer_name: c ? [c.first_name, c.last_name].filter(Boolean).join(' ') : '—',
    customer_phone: c?.phone ?? null,
    total_due: toMoney(lay.total_due),
    paid_total: toMoney(lay.paid_total),
    balance_remaining: toMoney(lay.balance_remaining),
    down_payment: toMoney(lay.down_payment),
    schedule_kind: lay.schedule_kind as LayawayScheduleKind,
    first_payment_due: lay.first_payment_due,
    final_due_date: lay.final_due_date,
    cancellation_fee_pct: toMoney(lay.cancellation_fee_pct),
    cancelled_at: lay.cancelled_at,
    completed_at: lay.completed_at,
    notes: lay.notes,
    created_at: lay.created_at,
  }

  return (
    <LayawayDetailContent
      layaway={view}
      items={items}
      payments={payments}
      canVoid={canVoid}
      canReturn={ctx.can('pos.layaway_cancel')}
      saleStatus={sale?.status ?? null}
      storeCreditOn={storeCreditOn}
      removals={removals}
      customerLink={customerLink}
      autoPrint={autoPrint}
      counterReader={await counterReaderView(ctx.tenantId)}
      otherLayaways={otherLayaways}
      canCredit={canCredit}
      canEditFee={ctx.can('pos.layaway_cancel_fee')}
      paymentTypes={await loadPaymentTypes(ctx.tenantId, { activeOnly: true })}
      statusView={statusView}
      itemMath={itemMath}
      cancellation={cancellation}
      downPaymentId={downId}
      consent={consent}
      hasPhone={!!c?.phone}
      returnsPanel={<SaleReturns supabase={ctx.supabase} tenantId={lay.tenant_id} saleId={lay.sale_id} can={ctx.can} />}
      notesPanel={<RecordNotes tenantId={ctx.tenantId} kind="layaway" recordId={lay.id} userId={ctx.userId} can={ctx.can} />}
      messagesPanel={
        <TransactionMessages
          tenantId={ctx.tenantId}
          target={{ kind: 'layaway', id: lay.id }}
          customerId={lay.customer_id}
          can={ctx.can}
          bare
        />
      }
    />
  )
}
