import { redirect } from 'next/navigation'
import { returnPermission } from '@/lib/pos/returns'
import { SaleReturns } from '@/components/pos/SaleReturns'
import { getCtx } from '@/lib/supabase/ctx'
import { signItemPhotos } from '@/lib/inventory/photos-server'
import { createAdminClient } from '@/lib/supabase/admin'
import { withoutVoidedLayawaySalePayments } from '@/lib/pos/layaway-sale-payments-server'
import { loadPaymentTypes, paymentTypeNames } from '@/lib/pos/payment-types-server'
import { RecordNotes } from '@/components/notes/RecordNotes'
import SaleDetailContent, {
  type SaleDetailItem,
  type SaleDetailPayment,
  type SaleDetailView,
  type SaleOnlineOrigin,
  type SaleDetailLoyalty,
  type SaleDetailStoreCredit,
} from './content'
import { computeBalance, toMoney } from '@/lib/pos/cart'
import { saleTaxLines } from '@/lib/pos/sales-tax'
import type {
  CardPresentStatus,
  PaymentMethod,
  SaleKind,
  SaleStatus,
} from '@/types/database-aliases'

type Params = Promise<{ id: string }>

export default async function SaleDetailPage(props: { params: Params }) {
  const { id } = await props.params
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')

  const { data: sale } = await ctx.supabase
    .from('sales')
    .select(
      `id, tenant_id, sale_number, sale_kind, status, customer_id,
       subtotal, tax_amount, tax_rate, discount_amount, total, paid_total,
       tax_breakdown, tax_exempt, tax_exempt_reason, tax_exempt_certificate,
       returned_total, notes, is_locked, completed_at, created_at, updated_at,
       void_reason, voided_at, voided_by, legacy_ref, counterparty_name,
       customer:customers(id, first_name, last_name, phone, email)`,
    )
    .eq('id', id)
    .eq('tenant_id', ctx.tenantId)
    .is('deleted_at', null)
    .maybeSingle()

  if (!sale) redirect('/sessions')

  // Module gate.
  const { data: tenant } = await ctx.supabase
    .from('tenants')
    .select('has_retail')
    .eq('id', sale.tenant_id)
    .maybeSingle()
  if (!tenant?.has_retail) redirect('/dashboard')

  const [{ data: itemRows }, { data: allPayRows }] = await Promise.all([
    ctx.supabase
      .from('sale_items')
      .select(
        'id, inventory_item_id, description, quantity, unit_price, line_discount, line_total, position, returned_qty',
      )
      .eq('sale_id', id)
      .is('deleted_at', null)
      .order('position', { ascending: true }),
    ctx.supabase
      .from('sale_payments')
      .select(
        'id, amount, payment_method, card_present_status, stripe_payment_intent_id, reader_id, notes, occurred_at, card_entry, card_last4, card_brand, card_auth_code, tip_amount, tip_user_id, payment_type_id, payment_reference',
      )
      .eq('sale_id', id)
      .is('deleted_at', null)
      .order('occurred_at', { ascending: false }),
  ])

  // A voided layaway payment keeps its sale_payments twin (patches/0164):
  // it is not money on this sale.
  const payRows =
    sale.sale_kind === 'layaway'
      ? await withoutVoidedLayawaySalePayments(
          ctx.supabase,
          sale.tenant_id,
          (allPayRows ?? []).map((p) => ({ ...p, sale_id: sale.id, method: p.payment_method as string })),
        )
      : allPayRows

  // The pieces' photos, as they are on their inventory records (view only
  // here). A free-text line has none.
  const photosById = await signItemPhotos(
    ctx.supabase,
    sale.tenant_id,
    [...new Set((itemRows ?? []).map((it) => it.inventory_item_id).filter((x): x is string => !!x))],
  )

  const items: SaleDetailItem[] = (itemRows ?? []).map((it) => ({
    id: it.id,
    inventory_item_id: it.inventory_item_id,
    description: it.description,
    quantity: Number(it.quantity),
    unit_price: Number(it.unit_price),
    line_discount: Number(it.line_discount ?? 0),
    line_total: Number(it.line_total ?? 0),
    position: it.position,
    returned_qty: Number(it.returned_qty ?? 0),
    photoUrls: it.inventory_item_id ? photosById.get(it.inventory_item_id) ?? [] : [],
  }))

  // Names of the employees a tip belongs to (patches/0096). Read with the
  // service-role client only for ids on this sale's own payments; the page
  // has already checked the user may see this sale.
  const tipUserIds = [...new Set((payRows ?? []).map((p) => p.tip_user_id).filter((v): v is string => !!v))]
  const tipNames = new Map<string, string>()
  if (tipUserIds.length > 0) {
    const { data: tipProfiles } = await createAdminClient().from('profiles').select('id, full_name').in('id', tipUserIds)
    for (const pr of tipProfiles ?? []) if (pr.full_name) tipNames.set(pr.id, pr.full_name)
  }

  // The shop's payment types by id (Zelle…, patches/0196), inactive ones too.
  const typeNames = (payRows ?? []).some((p) => p.payment_type_id) ? await paymentTypeNames(sale.tenant_id) : new Map<string, string>()
  const payments: SaleDetailPayment[] = (payRows ?? []).map((p) => ({
    id: p.id,
    amount: Number(p.amount),
    payment_method: p.payment_method as PaymentMethod,
    card_present_status: (p.card_present_status ??
      'not_used') as CardPresentStatus,
    stripe_payment_intent_id: p.stripe_payment_intent_id,
    reader_id: p.reader_id,
    notes: p.notes,
    occurred_at: p.occurred_at,
    card_entry: p.card_entry,
    card_last4: p.card_last4,
    card_brand: p.card_brand,
    card_auth_code: p.card_auth_code,
    tip_amount: Number(p.tip_amount ?? 0),
    tip_employee: p.tip_user_id ? (tipNames.get(p.tip_user_id) ?? null) : null,
    type_name: p.payment_type_id ? (typeNames.get(p.payment_type_id) ?? null) : null,
    reference: p.payment_reference ?? null,
  }))

  const c = (sale as unknown as {
    customer: {
      id: string
      first_name: string
      last_name: string
      phone: string | null
      email: string | null
    } | null
  }).customer

  const view: SaleDetailView = {
    id: sale.id,
    tenant_id: sale.tenant_id,
    sale_number: sale.sale_number ?? '',
    sale_kind: sale.sale_kind as SaleKind,
    status: sale.status as SaleStatus,
    customer_id: sale.customer_id,
    // An imported sale has no Sol Jewelry Suite customer: the name Lightspeed had.
    customer_name: c ? `${c.last_name}, ${c.first_name}` : (sale.counterparty_name ?? null),
    customer_phone: c?.phone ?? null,
    customer_email: c?.email ?? null,
    subtotal: toMoney(sale.subtotal),
    tax_amount: toMoney(sale.tax_amount),
    tax_rate: toMoney(sale.tax_rate),
    // The tax by tax line, as the sale itself kept it (patches/0095).
    tax_lines: saleTaxLines(sale.tax_breakdown, toMoney(sale.subtotal) - toMoney(sale.discount_amount)),
    // Rung up tax exempt (patches/0097): the reason and the certificate.
    tax_exempt: sale.tax_exempt
      ? { reason: sale.tax_exempt_reason ?? 'other', certificate: sale.tax_exempt_certificate }
      : null,
    discount_amount: toMoney(sale.discount_amount),
    total: toMoney(sale.total),
    paid_total: toMoney(sale.paid_total),
    returned_total: toMoney(sale.returned_total),
    balance: computeBalance({
      total: sale.total,
      paid_total: sale.paid_total,
    }),
    notes: sale.notes,
    is_locked: sale.is_locked,
    completed_at: sale.completed_at,
    created_at: sale.created_at,
    // Set below: a Lightspeed layaway that moved here lives in Sol Jewelry Suite.
    imported: false,
    void_reason: sale.void_reason,
    voided_at: sale.voided_at,
    voided_by_name: sale.voided_by
      ? ((
          await createAdminClient().from('profiles').select('full_name').eq('id', sale.voided_by).maybeSingle()
        ).data?.full_name ?? null)
      : null,
  }

  // Pull the linked layaway, if any.
  let layawayId: string | null = null
  if (sale.sale_kind === 'layaway') {
    const { data: lay } = await ctx.supabase
      .from('layaways')
      .select('id')
      .eq('sale_id', sale.id)
      .is('deleted_at', null)
      .maybeSingle()
    layawayId = lay?.id ?? null
  }
  // Booked from an online order (online_order_settle): where it came from.
  // The website's name is read with the service role (storefront_sites has
  // no policy) only for the site this shop's own order points at.
  let onlineOrigin: SaleOnlineOrigin | null = null
  {
    const { data: ord } = await ctx.supabase
      .from('online_orders')
      .select('id, order_number, source, fulfillment, storefront_site_id')
      .eq('tenant_id', sale.tenant_id)
      .eq('sale_id', sale.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (ord) {
      let siteName: string | null = null
      if (ord.source === 'site' && ord.storefront_site_id) {
        const { data: site } = await createAdminClient()
          .from('storefront_sites')
          .select('name')
          .eq('id', ord.storefront_site_id)
          .eq('tenant_id', sale.tenant_id)
          .maybeSingle()
        siteName = site?.name ?? null
      }
      onlineOrigin = {
        orderId: ord.id,
        orderNumber: ord.order_number,
        source: ord.source === 'site' || ord.source === 'live' ? ord.source : 'store',
        siteName,
        fulfillment: ord.fulfillment === 'ship' ? 'ship' : 'pickup',
      }
    }
  }

  // Imported from Lightspeed and still Lightspeed's (rule 40): no void or
  // return here. A layaway that moved (patches/0148) has a plan here: it is not.
  view.imported = sale.legacy_ref != null && layawayId == null

  // Loyalty: settings + (if enabled and customer present) balance + redemptions.
  const adminClient = createAdminClient()
  const { data: posSettings } = await adminClient
    .from('settings')
    .select('loyalty_enabled, loyalty_redemption_rate')
    .eq('tenant_id', sale.tenant_id)
    .maybeSingle()
  const loyaltyEnabled = !!posSettings?.loyalty_enabled
  const redemptionRate = posSettings?.loyalty_redemption_rate
    ? Number(posSettings.loyalty_redemption_rate)
    : 100

  let customerBalance = 0
  let customerFirstName = ''
  let redemptionsOnThisSale: {
    id: string
    points_delta: number
    created_at: string
  }[] = []
  if (loyaltyEnabled && sale.customer_id) {
    const [{ data: cust }, { data: redeems }] = await Promise.all([
      adminClient
        .from('customers')
        .select('first_name, loyalty_points_balance')
        .eq('id', sale.customer_id)
        .maybeSingle(),
      adminClient
        .from('loyalty_events')
        .select('id, points_delta, created_at')
        .eq('source_kind', 'sale')
        .eq('source_id', sale.id)
        .eq('kind', 'redeem_pos')
        .order('created_at', { ascending: false }),
    ])
    customerBalance = cust?.loyalty_points_balance ?? 0
    customerFirstName = cust?.first_name ?? ''
    redemptionsOnThisSale = redeems ?? []
  }

  const loyalty: SaleDetailLoyalty = {
    enabled: loyaltyEnabled,
    customerFirstName,
    customerBalance,
    redemptionRate,
    redemptionsOnThisSale,
  }

  // Store credit (patches/0053). The redemptions on this sale are read even
  // when the module is off so a closed sale still shows how it was paid.
  const { data: scSettings } = await adminClient
    .from('settings')
    .select('store_credit_enabled')
    .eq('tenant_id', sale.tenant_id)
    .maybeSingle()

  let storeCreditBalance = 0
  let storeCreditFirstName = customerFirstName
  let storeCreditRedemptions: SaleDetailStoreCredit['redemptionsOnThisSale'] = []
  if (sale.customer_id) {
    const [{ data: cust }, { data: scRows }] = await Promise.all([
      adminClient
        .from('customers')
        .select('first_name, store_credit_balance')
        .eq('id', sale.customer_id)
        .maybeSingle(),
      adminClient
        .from('store_credit_events')
        .select('id, amount_delta, created_at')
        .eq('source_kind', 'sale')
        .eq('source_id', sale.id)
        .eq('kind', 'redeem_pos')
        .order('created_at', { ascending: false }),
    ])
    storeCreditBalance = toMoney(cust?.store_credit_balance)
    storeCreditFirstName = cust?.first_name ?? customerFirstName

    // An entry that has already been undone is spent history, not a
    // reversible tender — drop it so the sale doesn't offer "Undo" twice.
    const redeemIds = (scRows ?? []).map((r) => r.id)
    const undone = new Set<string>()
    if (redeemIds.length > 0) {
      const { data: undoRows } = await adminClient
        .from('store_credit_events')
        .select('source_id')
        .eq('kind', 'redeem_undo')
        .eq('source_kind', 'store_credit_event')
        .in('source_id', redeemIds)
      for (const u of undoRows ?? []) {
        if (u.source_id) undone.add(u.source_id)
      }
    }
    storeCreditRedemptions = (scRows ?? [])
      .filter((r) => !undone.has(r.id))
      .map((r) => ({
        id: r.id,
        amount: Math.abs(toMoney(r.amount_delta)),
        created_at: r.created_at,
      }))
  }

  const storeCredit: SaleDetailStoreCredit = {
    enabled: scSettings?.store_credit_enabled === true,
    customerFirstName: storeCreditFirstName,
    balance: storeCreditBalance,
    redemptionsOnThisSale: storeCreditRedemptions,
  }

  return (
    <div className="space-y-5">
      <SaleDetailContent
        sale={view}
        items={items}
        payments={payments}
        layawayId={layawayId}
        onlineOrigin={onlineOrigin}
        loyalty={loyalty}
        storeCredit={storeCredit}
        canConfirmCard={ctx.can('pos.confirm_card')}
        canReturn={ctx.can(returnPermission(sale.sale_kind))}
        paymentTypes={await loadPaymentTypes(sale.tenant_id, { activeOnly: true })}
      />
      {/* Returns + Undo (patches/0212). */}
      <SaleReturns supabase={ctx.supabase} tenantId={sale.tenant_id} saleId={sale.id} can={ctx.can} />
      {/* Staff notes (patches/0206). */}
      <RecordNotes tenantId={sale.tenant_id} kind="sale" recordId={sale.id} userId={ctx.userId} can={ctx.can} />
    </div>
  )
}
