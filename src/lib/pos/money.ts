/**
 * Sale and layaway money movements — thin wrappers over the database
 * functions in patches/0076. The arithmetic, the row locks and the stock
 * flips all happen inside Postgres; nothing here reads a total, adds to it
 * and writes it back.
 *
 * Service role only. Every caller guards first (requireRoleInTenant, or the
 * webhook's signature + account checks) and passes the guarded tenant.
 */

import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { createAdminClient } from '@/lib/supabase/admin'
import { recordEarnSale, maybeCreditReferral } from '@/lib/loyalty/events'
import { endListing } from '@/lib/ebay/listings'
import type { PaymentMethod } from '@/types/database-aliases'
import type { SaleTaxMode, TaxExemption } from './sales-tax'
import type { RpcTenderLine } from './money-types'

type Fns = Database['public']['Functions']
type Admin = SupabaseClient<Database>

/** Error tokens the 0076 functions raise. Anything else maps to 'generic'. */
export const SALE_MONEY_ERRORS = [
  'sale_bad_kind',
  'cart_empty',
  'cart_too_large',
  'bad_tax_rate',
  'bad_tax_exempt',
  'customer_required',
  'no_open_session',
  'customer_not_found',
  'bad_line',
  'duplicate_item',
  'inventory_out_of_stock',
  // patches/0152: the piece is held for an online order / live sale.
  'inventory_reserved',
  // patches/0153: a firearm needs a customer and a 4473 + NICS before it sells.
  'ffl_4473_required',
  'ffl_customer_required',
  'ffl_firearm_status',
  'use_store_credit_redeem',
  'bad_amount',
  'card_needs_payment_intent',
  'sale_not_found',
  'sale_not_open',
  'use_layaway_payment',
  'payment_exceeds_balance',
  'balance_remaining',
  'layaway_not_found',
  'layaway_not_active',
  'consignment_below_floor_price',
  'bad_card_details',
  // patches/0163: paying several layaways together.
  'layaway_not_this_customer',
  'duplicate_layaway',
  'no_layaways',
  // patches/0196: payment types and split payments.
  'no_tenders',
  'bad_method',
  'payment_type_mismatch',
  'reference_too_long',
  'card_slip_required',
  // patches/0197: Pay together's tenders must add up to its layaways.
  'tenders_do_not_match',
] as const
export type SaleMoneyError = (typeof SALE_MONEY_ERRORS)[number] | 'generic'

export function saleMoneyError(message: string | null | undefined): SaleMoneyError {
  const m = message ?? ''
  return SALE_MONEY_ERRORS.find((t) => m.includes(t)) ?? 'generic'
}

/** The t.pos.errors key the counter screens show for a refusal. */
export function posErrorKey(err: SaleMoneyError): string {
  switch (err) {
    case 'inventory_out_of_stock':
    case 'duplicate_item':
      return 'inventoryOutOfStock'
    case 'inventory_reserved':
      return 'inventoryReserved'
    case 'ffl_4473_required':
      return 'firearmCheckRequired'
    case 'ffl_customer_required':
      return 'firearmCustomerRequired'
    case 'ffl_firearm_status':
      return 'firearmStatus'
    case 'no_open_session':
      return 'noOpenSession'
    case 'cart_empty':
      return 'cartEmpty'
    case 'customer_required':
      return 'customerRequiredForLayaway'
    case 'sale_not_open':
      return 'saleNotOpen'
    case 'payment_exceeds_balance':
      return 'paymentExceedsBalance'
    case 'balance_remaining':
      return 'balanceRemaining'
    case 'layaway_not_active':
      return 'layawayNotActive'
    case 'consignment_below_floor_price':
      return 'consignmentBelowFloor'
    case 'bad_card_details':
      return 'cardDetailsInvalid'
    case 'layaway_not_this_customer':
      return 'layawayNotThisCustomer'
    case 'payment_type_mismatch':
      return 'paymentTypeUnavailable'
    case 'card_slip_required':
      return 'cardDetailsInvalid'
    case 'tenders_do_not_match':
      return 'tendersOverDue'
    case 'no_tenders':
    case 'bad_method':
    case 'reference_too_long':
      return 'validationFailed'
    case 'duplicate_layaway':
    case 'no_layaways':
    case 'bad_line':
    case 'bad_tax_rate':
    case 'bad_tax_exempt':
    case 'bad_amount':
      return 'validationFailed'
    default:
      return 'generic'
  }
}

type Result<T> = { ok: true; data: T } | { ok: false; error: SaleMoneyError; message: string }

function fail<T>(where: string, message: string | undefined): Result<T> {
  console.error(`[pos.money] ${where}`, message)
  return { ok: false, error: saleMoneyError(message), message: message ?? '' }
}

export type SaleLineInput = {
  inventory_item_id: string | null
  description: string
  quantity: number
  unit_price: number
  line_discount: number
}

export async function saleCreate(args: {
  tenantId: string
  userId: string
  registerSessionId: string
  customerId: string | null
  taxRate: number
  /** 'shop' = the shop's tax lines, caps included; 'flat' = taxRate (0095); 'exempt' = no tax (0097). */
  taxMode: SaleTaxMode
  /** Set exactly when taxMode is 'exempt' — the database refuses any other pairing. */
  taxExempt: TaxExemption | null
  discount: number
  notes: string | null
  items: SaleLineInput[]
}): Promise<Result<{ saleId: string; saleNumber: string | null; total: number }>> {
  const params = {
    p_tenant_id: args.tenantId,
    p_user_id: args.userId,
    p_register_session_id: args.registerSessionId,
    p_sale_kind: 'retail',
    p_customer_id: args.customerId,
    p_tax_rate: args.taxRate,
    p_discount: args.discount,
    p_notes: args.notes,
    p_items: args.items,
    p_tax_mode: args.taxMode,
    p_tax_exempt_reason: args.taxExempt?.reason ?? null,
    p_tax_exempt_certificate: args.taxExempt?.certificate ?? null,
  } as unknown as Fns['sale_create']['Args']
  const { data, error } = await createAdminClient().rpc('sale_create', params)
  const row = data?.[0]
  if (error || !row) return fail('sale_create', error?.message)
  return { ok: true, data: { saleId: row.o_sale_id, saleNumber: row.o_sale_number, total: Number(row.o_total) } }
}

export async function layawayCreate(args: {
  tenantId: string
  userId: string
  registerSessionId: string
  customerId: string
  taxRate: number
  /** 'shop' = the shop's tax lines, caps included; 'flat' = taxRate (0095); 'exempt' = no tax (0097). */
  taxMode: SaleTaxMode
  /** Set exactly when taxMode is 'exempt' — the database refuses any other pairing. */
  taxExempt: TaxExemption | null
  discount: number
  notes: string | null
  items: SaleLineInput[]
  scheduleKind: string
  downPayment: number
  downMethod: PaymentMethod
  firstPaymentDue: string | null
  finalDueDate: string | null
  cancellationFeePct: number
}): Promise<Result<{ saleId: string; layawayId: string; layawayNumber: string | null; total: number; completed: boolean }>> {
  const params = {
    p_tenant_id: args.tenantId,
    p_user_id: args.userId,
    p_register_session_id: args.registerSessionId,
    p_customer_id: args.customerId,
    p_tax_rate: args.taxRate,
    p_discount: args.discount,
    p_notes: args.notes,
    p_items: args.items,
    p_schedule_kind: args.scheduleKind,
    p_down_payment: args.downPayment,
    p_down_method: args.downMethod,
    p_first_payment_due: args.firstPaymentDue,
    p_final_due_date: args.finalDueDate,
    p_cancellation_fee: args.cancellationFeePct,
    p_tax_mode: args.taxMode,
    p_tax_exempt_reason: args.taxExempt?.reason ?? null,
    p_tax_exempt_certificate: args.taxExempt?.certificate ?? null,
  } as unknown as Fns['layaway_create']['Args']
  const { data, error } = await createAdminClient().rpc('layaway_create', params)
  const row = data?.[0]
  if (error || !row) return fail('layaway_create', error?.message)
  return {
    ok: true,
    data: {
      saleId: row.o_sale_id,
      layawayId: row.o_layaway_id,
      layawayNumber: row.o_layaway_number,
      total: Number(row.o_total),
      completed: row.o_completed === true,
    },
  }
}

export async function saleAddPayment(args: {
  tenantId: string
  userId: string
  saleId: string
  amount: number
  method: PaymentMethod
  paymentIntentId: string | null
  readerId: string | null
  notes: string | null
}): Promise<Result<{ paymentId: string; counted: boolean; paidTotal: number; balance: number }>> {
  const params = {
    p_tenant_id: args.tenantId,
    p_sale_id: args.saleId,
    p_user_id: args.userId,
    p_amount: args.amount,
    p_method: args.method,
    p_stripe_pi: args.paymentIntentId,
    p_reader_id: args.readerId,
    p_notes: args.notes,
  } as unknown as Fns['sale_add_payment']['Args']
  const { data, error } = await createAdminClient().rpc('sale_add_payment', params)
  const row = data?.[0]
  if (error || !row) return fail('sale_add_payment', error?.message)
  return {
    ok: true,
    data: {
      paymentId: row.o_payment_id,
      counted: row.o_counted === true,
      paidTotal: Number(row.o_paid_total),
      balance: Number(row.o_balance),
    },
  }
}

/**
 * A card the shop ran on its own machine (patches/0085): recorded as settled
 * at once — counted in paid_total — with the slip's last 4, brand and
 * approval code. Same lock + balance rule as saleAddPayment.
 */
export async function saleAddExternalCard(args: {
  tenantId: string
  userId: string
  saleId: string
  amount: number
  last4: string
  brand: string
  authCode: string | null
  notes: string | null
}): Promise<Result<{ paymentId: string; paidTotal: number; balance: number }>> {
  const { data, error } = await createAdminClient().rpc('sale_add_external_card_payment', {
    p_tenant_id: args.tenantId,
    p_sale_id: args.saleId,
    p_user_id: args.userId,
    p_amount: args.amount,
    p_last4: args.last4,
    p_brand: args.brand,
    p_auth_code: args.authCode ?? undefined,
    p_notes: args.notes ?? undefined,
  })
  const row = data?.[0]
  if (error || !row) return fail('sale_add_external_card_payment', error?.message)
  return {
    ok: true,
    data: { paymentId: row.o_payment_id, paidTotal: Number(row.o_paid_total), balance: Number(row.o_balance) },
  }
}

export async function saleComplete(args: {
  tenantId: string
  userId: string | null
  saleId: string
}): Promise<Result<{ completed: boolean; reason: string }>> {
  const params = {
    p_tenant_id: args.tenantId,
    p_sale_id: args.saleId,
    p_user_id: args.userId,
  } as unknown as Fns['sale_complete']['Args']
  const { data, error } = await createAdminClient().rpc('sale_complete', params)
  const row = data?.[0]
  if (error || !row) return fail('sale_complete', error?.message)
  return { ok: true, data: { completed: row.o_completed === true, reason: row.o_reason } }
}

export type LayawayGroupPayment = {
  layawayId: string
  paymentId: string
  amount: number
  paidTotal: number
  balance: number
  completed: boolean
}

/**
 * Several layaways of ONE customer paid with one tender (patches/0163): each
 * through layaway_add_payment, all in one transaction — any refusal pays
 * nothing. Every payment carries the same payment_group_id.
 */
export async function layawayAddPayments(args: {
  tenantId: string
  userId: string
  customerId: string
  method: PaymentMethod
  lines: Array<{ layawayId: string; amount: number }>
  notes: string | null
  /** The card reader (patches/0185): an approved card, one PaymentIntent for the visit. */
  cardStatus?: Database['public']['Enums']['card_present_status']
  paymentIntentId?: string | null
}): Promise<Result<{ groupId: string; payments: LayawayGroupPayment[] }>> {
  const { data, error } = await createAdminClient().rpc('layaway_add_payments', {
    p_tenant_id: args.tenantId,
    p_user_id: args.userId,
    p_customer_id: args.customerId,
    p_method: args.method,
    p_card_status: args.cardStatus ?? 'not_used',
    p_lines: args.lines.map((l) => ({ layaway_id: l.layawayId, amount: l.amount })),
    p_notes: args.notes ?? undefined,
    p_stripe_pi: args.paymentIntentId ?? undefined,
  })
  if (error || !data) return fail('layaway_add_payments', error?.message)
  const out = data as unknown as {
    group_id: string
    payments: Array<{ layaway_id: string; payment_id: string; amount: number; paid_total: number; balance: number; completed: boolean }>
  }
  return {
    ok: true,
    data: {
      groupId: out.group_id,
      payments: out.payments.map((p) => ({
        layawayId: p.layaway_id,
        paymentId: p.payment_id,
        amount: Number(p.amount),
        paidTotal: Number(p.paid_total),
        balance: Number(p.balance),
        completed: p.completed === true,
      })),
    },
  }
}

export type LayawayPaymentOutcome = {
  paymentId: string | null
  paidTotal: number
  balance: number
  completed: boolean
  /** applied | overpaid | duplicate | layaway_not_active */
  reason: string
  /** Charged but not applied — must be refunded (online payments only). */
  excess: number
}

export async function layawayAddPayment(args: {
  tenantId: string
  /** null for the Stripe webhook (system). */
  userId: string | null
  layawayId: string
  amount: number
  method: PaymentMethod
  cardStatus: Database['public']['Enums']['card_present_status']
  paymentIntentId?: string | null
  /** Set by the webhook only: makes the post idempotent and turns refusals into reasons. */
  stripeSessionId?: string | null
  notes?: string | null
}): Promise<Result<LayawayPaymentOutcome>> {
  const params = {
    p_tenant_id: args.tenantId,
    p_layaway_id: args.layawayId,
    p_user_id: args.userId,
    p_amount: args.amount,
    p_method: args.method,
    p_card_status: args.cardStatus,
    p_stripe_pi: args.paymentIntentId ?? null,
    p_stripe_session: args.stripeSessionId ?? null,
    p_notes: args.notes ?? null,
  } as unknown as Fns['layaway_add_payment']['Args']
  const { data, error } = await createAdminClient().rpc('layaway_add_payment', params)
  const row = data?.[0]
  if (error || !row) return fail('layaway_add_payment', error?.message)
  return {
    ok: true,
    data: {
      paymentId: row.o_payment_id,
      paidTotal: Number(row.o_paid_total),
      balance: Number(row.o_balance),
      completed: row.o_completed === true,
      reason: row.o_reason,
      excess: Number(row.o_excess ?? 0),
    },
  }
}

/**
 * What follows a completed sale outside the database: ending any live eBay
 * listing for a piece that just sold, loyalty points and a referral bonus
 * (both idempotent — loyalty_events_idempotency). Called by every path that
 * can complete a sale: the counter, a layaway paid off at the counter or
 * online, and an online store order.
 */
export async function afterSaleCompleted(args: { admin?: Admin; tenantId: string; saleId: string }): Promise<void> {
  const admin = args.admin ?? createAdminClient()
  await endEbayListingsForSale(admin, args.tenantId, args.saleId)
  const { data: sale } = await admin
    .from('sales')
    .select('customer_id, subtotal, status')
    .eq('id', args.saleId)
    .eq('tenant_id', args.tenantId)
    .maybeSingle()
  if (!sale?.customer_id || sale.status !== 'completed') return

  const { data: settings } = await admin
    .from('settings')
    .select('loyalty_enabled, loyalty_earn_rate_retail, loyalty_referral_bonus')
    .eq('tenant_id', args.tenantId)
    .maybeSingle()
  if (!settings?.loyalty_enabled) return

  await recordEarnSale({
    admin,
    tenantId: args.tenantId,
    customerId: sale.customer_id,
    saleId: args.saleId,
    subtotal: Number(sale.subtotal),
    rate: Number(settings.loyalty_earn_rate_retail),
  })
  await maybeCreditReferral({
    admin,
    tenantId: args.tenantId,
    customerId: sale.customer_id,
    bonusPoints: settings.loyalty_referral_bonus,
  })
}

/**
 * A piece sold here must stop selling on eBay (PLAN Phase 3, must-not-break).
 * Best effort: an eBay failure never undoes a sale; it is logged and the
 * listing stays visible to staff as still active.
 */
async function endEbayListingsForSale(admin: Admin, tenantId: string, saleId: string): Promise<void> {
  const { data: lines } = await admin
    .from('sale_items')
    .select('inventory_item_id')
    .eq('sale_id', saleId)
    .eq('tenant_id', tenantId)
    .not('inventory_item_id', 'is', null)
  const itemIds = (lines ?? []).map((l) => l.inventory_item_id as string)
  if (itemIds.length === 0) return
  const { data: listings } = await admin
    .from('ebay_listings')
    .select('id')
    .eq('tenant_id', tenantId)
    .in('inventory_item_id', itemIds)
    .in('status', ['active', 'submitting'])
  for (const l of listings ?? []) {
    try {
      await endListing({ tenantId, listingId: l.id, reason: 'NOT_AVAILABLE' })
    } catch (err) {
      console.error('[pos.afterSale] eBay listing not ended', l.id, err)
    }
  }
}

/**
 * Several tenders on one payment (patches/0196). `lines` are the APPLIED
 * amounts from planSplit / tenderLinesForRpc (src/lib/pos/tenders.ts): every
 * line goes through the same database function as a single payment, in one
 * transaction — a refusal books nothing.
 */
export type { RpcTenderLine } from './money-types'

export async function saleAddTenders(args: {
  tenantId: string
  userId: string
  saleId: string
  lines: RpcTenderLine[]
}): Promise<Result<{ paymentIds: string[]; paidTotal: number; balance: number }>> {
  const { data, error } = await createAdminClient().rpc('sale_add_tenders', {
    p_tenant_id: args.tenantId,
    p_sale_id: args.saleId,
    p_user_id: args.userId,
    p_lines: args.lines as unknown as Database['public']['Functions']['sale_add_tenders']['Args']['p_lines'],
  })
  if (error || !data) return fail('sale_add_tenders', error?.message)
  const r = data as { payment_ids?: string[]; paid_total?: number; balance?: number }
  return { ok: true, data: { paymentIds: r.payment_ids ?? [], paidTotal: Number(r.paid_total ?? 0), balance: Number(r.balance ?? 0) } }
}

export async function layawayAddTenders(args: {
  tenantId: string
  userId: string
  layawayId: string
  lines: RpcTenderLine[]
  notes?: string | null
}): Promise<
  Result<{
    groupId: string | null
    payments: Array<{ paymentId: string; amount: number; paidTotal: number; balance: number; completed: boolean }>
  }>
> {
  const { data, error } = await createAdminClient().rpc('layaway_add_tenders', {
    p_tenant_id: args.tenantId,
    p_layaway_id: args.layawayId,
    p_user_id: args.userId,
    p_lines: args.lines as unknown as Database['public']['Functions']['layaway_add_tenders']['Args']['p_lines'],
    p_notes: args.notes ?? undefined,
  })
  if (error || !data) return fail('layaway_add_tenders', error?.message)
  const r = data as {
    group_id?: string | null
    payments?: Array<{ payment_id: string; amount: number; paid_total: number; balance: number; completed: boolean }>
  }
  return {
    ok: true,
    data: {
      groupId: r.group_id ?? null,
      payments: (r.payments ?? []).map((p) => ({
        paymentId: p.payment_id,
        amount: Number(p.amount),
        paidTotal: Number(p.paid_total),
        balance: Number(p.balance),
        completed: p.completed === true,
      })),
    },
  }
}

/**
 * Pay together paid with several tenders (patches/0197): the tenders are
 * spread over the layaways in layaway order, one group, one transaction.
 * `tenders` are planTenders' applied lines and must add up to `lines`.
 */
export async function layawayAddPaymentsTenders(args: {
  tenantId: string
  userId: string
  customerId: string
  lines: Array<{ layawayId: string; amount: number }>
  tenders: RpcTenderLine[]
  notes: string | null
}): Promise<Result<{ groupId: string; payments: LayawayGroupPayment[] }>> {
  const { data, error } = await createAdminClient().rpc('layaway_add_payments_tenders', {
    p_tenant_id: args.tenantId,
    p_user_id: args.userId,
    p_customer_id: args.customerId,
    p_lines: args.lines.map((l) => ({ layaway_id: l.layawayId, amount: l.amount })),
    p_tenders: args.tenders as unknown as Database['public']['Functions']['layaway_add_payments_tenders']['Args']['p_tenders'],
    p_notes: args.notes ?? undefined,
  })
  if (error || !data) return fail('layaway_add_payments_tenders', error?.message)
  const out = data as unknown as {
    group_id: string
    payments: Array<{ layaway_id: string; payment_id: string; amount: number; paid_total: number; balance: number; completed: boolean }>
  }
  return {
    ok: true,
    data: {
      groupId: out.group_id,
      payments: out.payments.map((p) => ({
        layawayId: p.layaway_id,
        paymentId: p.payment_id,
        amount: Number(p.amount),
        paidTotal: Number(p.paid_total),
        balance: Number(p.balance),
        completed: p.completed === true,
      })),
    },
  }
}

/**
 * A new layaway whose DOWN PAYMENT is several tenders (patches/0197):
 * layaway_create with no down payment, then layaway_add_tenders, one
 * transaction. Same arguments as layawayCreate, the down payment as tenders.
 */
export async function layawayCreateTenders(
  args: Omit<Parameters<typeof layawayCreate>[0], 'downPayment' | 'downMethod'> & { downLines: RpcTenderLine[] },
): Promise<Result<{ saleId: string; layawayId: string; layawayNumber: string | null; total: number; completed: boolean }>> {
  const { data, error } = await createAdminClient().rpc('layaway_create_tenders', {
    p_tenant_id: args.tenantId,
    p_user_id: args.userId,
    p_register_session_id: args.registerSessionId,
    p_customer_id: args.customerId,
    p_tax_rate: args.taxRate,
    p_discount: args.discount,
    p_notes: args.notes ?? '',
    p_items: args.items as unknown as Database['public']['Functions']['layaway_create_tenders']['Args']['p_items'],
    p_schedule_kind: args.scheduleKind,
    p_first_payment_due: args.firstPaymentDue as string,
    p_final_due_date: args.finalDueDate as string,
    p_cancellation_fee: args.cancellationFeePct,
    p_tax_mode: args.taxMode,
    p_tax_exempt_reason: (args.taxExempt?.reason ?? null) as string,
    p_tax_exempt_certificate: (args.taxExempt?.certificate ?? null) as string,
    p_down_lines: args.downLines as unknown as Database['public']['Functions']['layaway_create_tenders']['Args']['p_down_lines'],
  })
  const row = data?.[0]
  if (error || !row) return fail('layaway_create_tenders', error?.message)
  return {
    ok: true,
    data: {
      saleId: row.o_sale_id,
      layawayId: row.o_layaway_id,
      layawayNumber: row.o_layaway_number,
      total: Number(row.o_total),
      completed: row.o_completed === true,
    },
  }
}
