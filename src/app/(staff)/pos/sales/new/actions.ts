'use server'

import { revalidatePath } from 'next/cache'
import { layawayCreateSchema, taxExemptionOf } from '@/lib/validations/pos'
import { logAudit } from '@/lib/audit'
import { externalCardSchema, type ExternalCard } from '@/lib/pos/card'
import {
  afterSaleCompleted,
  layawayCreate,
  layawayCreateTenders,
  posErrorKey,
  saleAddExternalCard,
  saleAddPayment,
  saleAddTenders,
  saleComplete,
} from '@/lib/pos/money'
import { planTenders } from '@/lib/pos/tenders'
import { loadShopReader } from '@/lib/pos/reader-server'
import { tenantStripeReady } from '@/lib/stripe/terminal'
import type { PaymentMethod } from '@/types/database-aliases'
import { setNewLayawayEnvelope } from '@/lib/envelope/save'
import { customerAlertGate, markOverrideUsed } from '@/lib/customers/alerts-server'
import { autoAssignSalesperson } from '@/lib/clienteling/assign-server'
import { cardIdGate, recordCardIdCheck, type CardIdPass } from '@/lib/pos/card-id-server'
import { cardPartOf } from '@/lib/pos/card-id'
import {
  counterContext,
  applyStoreCredit,
  checkStoreCredit,
  createRetailSale,
  readStoreCredit,
  readCardAmount,
  parseRetail,
  readItems,
  toLines,
  type CounterContext,
  type IncomingItem,
} from './sale-core'

/**
 * Create-sale + create-layaway actions (Charge with cash or a card machine
 * slip). Charge on the card reader lives in reader-actions.ts; both share
 * sale-core.ts.
 *
 *   - retail  : sale_create (0076) → the tender → sale_complete, all in this
 *               request; the clerk stays on New sale. A refused step leaves
 *               the sale open and the clerk lands on its page.
 *   - layaway : sale + stock hold + layaway + down payment in one database
 *               transaction (layaway_create); redirect to /pos/layaways/[id].
 */

export type CreateSaleResult = {
  error?: string
  fieldErrors?: Record<string, string>
  redirectTo?: string
  /** Paid and completed at the counter: stay on New sale with an empty cart. */
  completed?: { saleId: string; saleNumber: string | null; total: number; tender: 'cash' | 'card' | 'split'; change?: number }
  /** A new layaway whose down payment (or its rest) goes on the card reader:
   *  the layaway is written; the popup now charges this on the reader through
   *  the layaway's own reader action (booked only once approved). */
  reader?: { layawayId: string; amount: number }
}

// ── Create sale (retail OR layaway) ────────────────────────────────────────

export async function createSaleAction(
  formData: FormData,
): Promise<CreateSaleResult> {
  const cc = await counterContext()
  if (!cc.ok) return { error: cc.error }
  const c = cc.c

  if (String(formData.get('sale_kind') ?? 'retail') === 'layaway') {
    return createLayawayInternal({
      formData,
      items: readItems(formData),
      userId: c.userId,
      tenantId: c.tenantId,
      registerSessionId: c.registerSessionId,
      supabase: c.supabase,
    })
  }

  // ── Retail sale ──
  const parsed = parseRetail(formData)
  if (!parsed.ok) return { error: parsed.error }

  // Card = a card machine slip (patches/0085). Checked BEFORE the sale is
  // written, so a typo never leaves an unpaid sale behind.
  let tender: CounterTender = { kind: 'cash' }
  if (formData.get('tender') === 'card') {
    const card = externalCardSchema.safeParse({
      last4: formData.get('card_last4') ?? '',
      brand: formData.get('card_brand') ?? '',
      auth_code: formData.get('card_auth_code'),
    })
    if (!card.success) return { error: 'cardDetailsInvalid' }
    tender = { kind: 'card', card: card.data }
  } else if (formData.get('tender') === 'split') {
    // Several tenders (patches/0196): their shape is checked before the
    // sale is written; they are planned against the sale's real total after.
    const raw = String(formData.get('tenders') ?? '')
    const shape = planTenders(raw, Number.MAX_SAFE_INTEGER / 1000)
    if (!shape.ok) return { error: shape.error }
    tender = { kind: 'split', raw }
  }

  // Store credit chosen in the Charge popup: checked BEFORE the sale is
  // written (on, a customer, enough balance).
  const credit = readStoreCredit(formData)
  if (!credit.ok) return { error: credit.error }
  const creditRefused = await checkStoreCredit(c, parsed.v.customer_id ?? null, credit.amount)
  if (creditRefused) return { error: creditRefused }

  // ID for card payments (patches/0284): the card amount the popup showed,
  // checked before anything is written; again below with the real amount.
  const shownCard = tender.kind === 'cash' ? null : readCardAmount(formData)
  if (shownCard != null) {
    const pre = await cardIdGate({ tenantId: c.tenantId, userId: c.userId, kind: 'sale', customerId: parsed.v.customer_id, cardAmount: shownCard })
    if (!pre.ok) return { error: pre.error }
  }

  // One database transaction (0076 sale_create): totals in cents, every
  // linked piece row-locked and still available — two registers cannot sell
  // the same item (REVIEW-2026-11-11 finding 13).
  const created = await createRetailSale(c, parsed.v)
  if (!created.ok) return { error: created.error }
  const sale = created.sale

  // The credit is spent first; the tender pays what it leaves. If the credit
  // could not be spent the sale stays open and the clerk lands on its page.
  let due = sale.total
  let creditSpent = 0
  if (credit.amount > 0) {
    const spent = await applyStoreCredit(c, sale, parsed.v.customer_id ?? null, credit.amount)
    if (!spent.ok) {
      revalidatePath('/pos/sales')
      return { redirectTo: `/pos/sales/${sale.saleId}` }
    }
    creditSpent = spent.applied
    due = Math.round((sale.total - spent.applied) * 100) / 100
  }

  // The real card amount — the check that counts. Refused = no card is
  // recorded; the sale stays open on its page (its Add payment checks again).
  let idPass: CardIdPass | null = null
  if (tender.kind !== 'cash' && due > 0) {
    const planned = tender.kind === 'split' ? planTenders(tender.raw, due) : null
    const cardAmount = tender.kind === 'card' ? due : planned?.ok ? cardPartOf(planned.plan.lines) : 0
    const gate = await cardIdGate({ tenantId: c.tenantId, userId: c.userId, kind: 'sale', customerId: parsed.v.customer_id, cardAmount })
    if (!gate.ok) {
      revalidatePath('/pos/sales')
      return { redirectTo: `/pos/sales/${sale.saleId}` }
    }
    idPass = gate.pass
  }

  const settled = await settleAtCounter(c, sale.saleId, due, tender)
  // Kept even when a later step refused (the card may already be on the sale).
  await recordCardIdCheck({ tenantId: c.tenantId, userId: c.userId, pass: idPass, recordId: sale.saleId, paymentRef: `sale:${sale.saleId}:charge` })

  revalidatePath('/sessions')
  revalidatePath('/pos/sales')
  // Done at the counter → ready for the next customer. A step that refused
  // leaves the sale open; the clerk finishes it on the sale page.
  // With store credit in it the banner says "paid", not "paid in cash".
  if (settled) return { completed: { ...sale, tender: creditSpent > 0 ? 'split' : tender.kind, change: settled.change } }
  return { redirectTo: `/pos/sales/${sale.saleId}` }
}

type CounterTender = { kind: 'cash' } | { kind: 'card'; card: ExternalCard } | { kind: 'split'; raw: string }

// ── Create layaway (called via createSaleAction with sale_kind='layaway') ──

async function createLayawayInternal(args: {
  formData: FormData
  items: IncomingItem[]
  userId: string
  tenantId: string
  registerSessionId: string
  supabase: CounterContext['supabase']
}): Promise<CreateSaleResult> {
  const parsed = layawayCreateSchema.safeParse({
    customer_id: args.formData.get('customer_id'),
    tax_rate: args.formData.get('tax_rate'),
    tax_mode: args.formData.get('tax_mode'),
    tax_exempt_reason: args.formData.get('tax_exempt_reason'),
    tax_exempt_certificate: args.formData.get('tax_exempt_certificate'),
    discount_amount: args.formData.get('discount_amount'),
    schedule_kind: args.formData.get('schedule_kind') ?? 'weekly',
    down_payment: args.formData.get('down_payment'),
    down_payment_method:
      args.formData.get('down_payment_method') ?? 'cash',
    first_payment_due: args.formData.get('first_payment_due'),
    final_due_date: args.formData.get('final_due_date'),
    cancellation_fee_pct: args.formData.get('cancellation_fee_pct'),
    notes: args.formData.get('notes'),
    layaway_term_id: args.formData.get('layaway_term_id'),
    tracking_number: args.formData.get('tracking_number'),
    items: args.items,
  })
  if (!parsed.success) {
    return { error: 'customerRequiredForLayaway' }
  }
  const v = parsed.data
  if (v.items.length === 0) return { error: 'cartEmpty' }
  // Every layaway opens with an envelope number (patches/0188): the dialog's
  // popup asks for one or generates one, so none here is a stale screen.
  if (!v.tracking_number) return { error: 'envelopeRequired' }

  // Customer alerts (patches/0222): a blocking alert or the ban is refused
  // unless someone allowed to override approved it on the picker's popup.
  const alertGate = await customerAlertGate({
    tenantId: args.tenantId,
    customerId: v.customer_id,
    kind: 'layaway',
    userId: args.userId,
  })
  if (!alertGate.ok) return { error: alertGate.error }

  // Sale, lines, stock hold, layaway row and down payment in one database
  // transaction (patches/0076). A down payment at the layaway counter is
  // money in hand — a card here is run on the shop's own terminal, so it
  // counts now; there is no PaymentIntent waiting to settle.
  const common = {
    tenantId: args.tenantId,
    userId: args.userId,
    registerSessionId: args.registerSessionId,
    customerId: v.customer_id,
    taxRate: v.tax_rate,
    taxMode: v.tax_mode,
    taxExempt: taxExemptionOf(v),
    discount: v.discount_amount,
    notes: v.notes,
    items: toLines(v.items),
    scheduleKind: v.schedule_kind,
    firstPaymentDue: v.first_payment_due,
    finalDueDate: v.final_due_date,
    cancellationFeePct: v.cancellation_fee_pct,
  }
  // A down payment of several tenders / a payment type / the card machine's
  // slip (patches/0196-0197): planned against the down payment, which they
  // must cover exactly (cash beyond it is change); booked with the layaway in
  // one transaction (layaway_create_tenders).
  //
  // On the card reader (down_on_reader): the reader takes the whole down
  // payment, or what the other tenders leave. The layaway is written with
  // those other tenders only; the reader's share is charged next through the
  // layaway's own reader action (rule 55) and booked once the card is
  // approved — never counted before.
  const onReader = args.formData.get('down_on_reader') === '1' && v.down_payment > 0
  if (onReader) {
    // Can this shop take a reader charge at all? Check before writing anything.
    const reader = await loadShopReader(args.tenantId)
    if (!reader) return { error: 'readerNotPaired' }
    if (!(await tenantStripeReady(args.tenantId))) return { error: 'tenantStripeNotConnected' }
  }
  const downRaw = args.formData.get('down_tenders')
  let downTenders: ReturnType<typeof planTenders> | null = null
  if (typeof downRaw === 'string' && downRaw.trim() !== '' && downRaw.trim() !== '[]' && v.down_payment > 0) {
    downTenders = planTenders(downRaw, v.down_payment)
    if (!downTenders.ok) return { error: downTenders.error }
    if (downTenders.plan.remaining > 0 && !onReader) return { error: 'balanceRemaining' }
  }
  const readerAmount = onReader ? (downTenders?.ok ? downTenders.plan.remaining : v.down_payment) : 0

  // ID for card payments (patches/0284), before anything is written: the card
  // machine part of the down payment + what goes on the reader. The reader's
  // share is checked again when it is charged (the layaway's reader action).
  const machineCard =
    downTenders && downTenders.ok
      ? cardPartOf(downTenders.plan.lines)
      : !onReader && v.down_payment_method === 'card'
        ? v.down_payment
        : 0
  const idGate = await cardIdGate({
    tenantId: args.tenantId,
    userId: args.userId,
    kind: 'layaway',
    customerId: v.customer_id,
    cardAmount: machineCard + readerAmount,
  })
  if (!idGate.ok) return { error: idGate.error }

  const r =
    downTenders && downTenders.ok
      ? await layawayCreateTenders({ ...common, downLines: downTenders.plan.lines })
      : await layawayCreate({
          ...common,
          downPayment: onReader ? 0 : v.down_payment,
          downMethod: (onReader ? 'cash' : v.down_payment_method) as PaymentMethod,
        })
  if (!r.ok) return { error: posErrorKey(r.error) }
  await markOverrideUsed(args.tenantId, alertGate.overrideId, r.data.layawayId)
  // The evidence for the card machine part (the reader's share keeps its own
  // when it is charged).
  if (machineCard > 0) {
    await recordCardIdCheck({ tenantId: args.tenantId, userId: args.userId, pass: idGate.pass, recordId: r.data.layawayId, paymentRef: `layaway:${r.data.layawayId}:down` })
  }
  // Sales CRM: a customer nobody has becomes this clerk's (never fails the layaway).
  await autoAssignSalesperson({ tenantId: args.tenantId, customerId: v.customer_id, userId: args.userId, how: 'auto_layaway' })

  const trackingNumber = await setNewLayawayEnvelope({
    supabase: args.supabase,
    tenantId: args.tenantId,
    layawayId: r.data.layawayId,
    userId: args.userId,
    envelope: v.tracking_number,
  })

  await logAudit({
    tenantId: args.tenantId,
    userId: args.userId,
    action: 'layaway_create',
    tableName: 'layaways',
    recordId: r.data.layawayId,
    changes: {
      layaway_number: r.data.layawayNumber,
      sale_id: r.data.saleId,
      total_due: r.data.total,
      down_payment: v.down_payment,
      schedule_kind: v.schedule_kind,
      first_payment_due: v.first_payment_due,
      final_due_date: v.final_due_date,
      cancellation_fee_pct: v.cancellation_fee_pct,
      terms: await layawayTermsLabel(args.supabase, args.tenantId, v.layaway_term_id),
      completed: r.data.completed,
      ...(readerAmount > 0 ? { down_on_reader: readerAmount } : {}),
      ...(trackingNumber ? { tracking_number: trackingNumber } : {}),
      ...(v.tax_mode === 'exempt'
        ? { tax_exempt_reason: v.tax_exempt_reason, tax_exempt_certificate: v.tax_exempt_certificate }
        : {}),
    },
  })
  if (r.data.completed) await afterSaleCompleted({ tenantId: args.tenantId, saleId: r.data.saleId })

  revalidatePath('/sessions')
  revalidatePath('/pos/layaways')
  // ?print=1: the layaway page opens the print dialog, like a paid sale.
  const redirectTo = `/pos/layaways/${r.data.layawayId}?print=1`
  if (readerAmount > 0) return { redirectTo, reader: { layawayId: r.data.layawayId, amount: readerAmount } }
  return { redirectTo }
}

/**
 * Name of the saved terms (patches/0093) the clerk picked, for the audit
 * trail. 'custom' when the terms were typed by hand.
 */
async function layawayTermsLabel(
  supabase: CounterContext['supabase'],
  tenantId: string,
  termId: string | null | undefined,
): Promise<string> {
  if (!termId) return 'custom'
  const { data } = await supabase
    .from('layaway_terms')
    .select('name')
    .eq('id', termId)
    .eq('tenant_id', tenantId)
    .maybeSingle()
  return data?.name ?? 'custom'
}

/**
 * Charge: record the tender for `total` — what is left to pay after any
 * store credit — and complete the sale,
 * through the same database functions the sale page uses (row locks, cents,
 * idempotent complete).
 *   cash  sale_add_payment
 *   card  sale_add_external_card_payment (0085) — the shop's card machine
 *         already approved it, so it counts at once.
 * If a step refuses, the sale stays OPEN and the clerk lands on its page,
 * where payment can be taken by hand — the sale itself is already saved, so
 * nothing is lost.
 */
async function settleAtCounter(
  args: { userId: string; tenantId: string },
  saleId: string,
  total: number,
  tender: CounterTender,
): Promise<{ change: number } | null> {
  const { userId, tenantId } = args
  let change = 0
  if (total > 0 && tender.kind === 'split') {
    // Every tender in one transaction; they must cover the whole total here
    // (the card reader's share goes through reader-actions.ts).
    const planned = planTenders(tender.raw, total)
    if (!planned.ok || planned.plan.remaining > 0) return null
    const paid = await saleAddTenders({ tenantId, userId, saleId, lines: planned.plan.lines })
    if (!paid.ok) return null
    change = planned.plan.change
    await logAudit({
      tenantId,
      userId,
      action: 'sale_payment_add',
      tableName: 'sale_payments',
      recordId: saleId,
      changes: {
        at: 'charge',
        split: planned.plan.lines.map((l) => ({ method: l.method, amount: l.amount, type_id: l.type_id, reference: l.reference })),
        paid_total: paid.data.paidTotal,
      },
    })
  } else if (total > 0 && tender.kind !== 'split') {
    const paid =
      tender.kind === 'cash'
        ? await saleAddPayment({
            tenantId,
            userId,
            saleId,
            amount: total,
            method: 'cash',
            paymentIntentId: null,
            readerId: null,
            notes: null,
          })
        : await saleAddExternalCard({
            tenantId,
            userId,
            saleId,
            amount: total,
            last4: tender.card.last4,
            brand: tender.card.brand,
            authCode: tender.card.auth_code,
            notes: null,
          })
    if (!paid.ok) return null
    await logAudit({
      tenantId,
      userId,
      action: 'sale_payment_add',
      tableName: 'sale_payments',
      recordId: saleId,
      changes:
        tender.kind === 'cash'
          ? { amount: total, payment_method: 'cash', paid_total: paid.data.paidTotal, at: 'charge' }
          : {
              amount: total,
              payment_method: 'card',
              card_entry: 'external',
              card_brand: tender.card.brand,
              card_last4: tender.card.last4,
              paid_total: paid.data.paidTotal,
              at: 'charge',
            },
    })
  }
  const done = await saleComplete({ tenantId, userId, saleId })
  if (!done.ok || !done.data.completed) return null
  await logAudit({
    tenantId,
    userId,
    action: 'sale_complete',
    tableName: 'sales',
    recordId: saleId,
    changes: { total, at: 'charge' },
  })
  // Loyalty earn, referral, eBay end — same as completing on the sale page.
  await afterSaleCompleted({ tenantId, saleId })
  return { change }
}
