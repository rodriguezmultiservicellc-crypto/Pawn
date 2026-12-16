'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useI18n } from '@/lib/i18n/context'
import {
  Cart,
  type CartLineState,
} from '@/components/pos/Cart'
import {
  LayawayScheduleDialog,
  type LayawayOpenResult,
  type LayawayScheduleSubmit,
} from '@/components/pos/LayawayScheduleDialog'
import { startLayawayPaymentOnReaderAction } from '../../layaways/[id]/actions'
import type { InventoryPickRow } from '@/components/pos/AddInventoryItemDialog'
import type { QuickSaleButton, QuickSaleLayout } from '@/lib/pos/quick-sale'
import type { CardSlip } from '@/components/pos/CardSlipFields'
import { createSaleAction } from './actions'
import { startReaderChargeAction, withdrawUnpaidReaderSaleAction } from './reader-actions'
import { cardIdOr, shownCardAmount } from '@/lib/pos/card-id'
import { formatMoney } from '@/lib/format/money'
import type { LayawayTerm } from '@/lib/pos/layaway-terms'
import { computeCartTotals, taxModeFor, type ShopTax, type TaxExemption } from '@/lib/pos/sales-tax'
import { Printer } from '@phosphor-icons/react'
import { PrintReceiptDialog } from '@/components/pos/PrintReceiptDialog'
import type { PaymentType } from '@/lib/pos/payment-types'

export default function NewSaleForm({
  inventory,
  initialCustomerId,
  quickSales,
  quickSaleLayout,
  canEditQuickSales,
  canAddOutOfStock,
  reader,
  stripeTestMode,
  layawayTerms,
  canEditLayawayTerms,
  timezone,
  shopTax,
  paymentTypes,
}: {
  inventory: InventoryPickRow[]
  initialCustomerId: string | null
  quickSales: QuickSaleButton[]
  /** Settings → Quick sale: a row above the cart, or tiles left of it. */
  quickSaleLayout: QuickSaleLayout
  canEditQuickSales: boolean
  canAddOutOfStock: boolean
  reader: { label: string | null } | null
  stripeTestMode: boolean
  /** The shop's active saved layaway terms (patches/0093), in list order. */
  layawayTerms: LayawayTerm[]
  canEditLayawayTerms: boolean
  /** The shop's timezone: layaway due dates count from the shop's "today". */
  timezone: string
  /** The shop's sales tax (Settings → Sales tax): total percent + its tax lines. */
  shopTax: ShopTax
  /** The shop's active payment types (Zelle…, patches/0196): Split. */
  paymentTypes: PaymentType[]
}) {
  const { t } = useI18n()
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  // Last cash sale finished at the counter, and a key that remounts the cart
  // empty for the next customer.
  const [lastSale, setLastSale] = useState<{
    saleId: string
    saleNumber: string | null
    total: number
    tender: 'cash' | 'card' | 'split'
    /** Tip added on the card reader, on top of the total. */
    tip?: number
    /** Cash handed back on a split payment. */
    change?: number
  } | null>(null)
  const [cartKey, setCartKey] = useState(0)
  // The sale just paid — asks "Print the receipt?" right away.
  const [printFor, setPrintFor] = useState<{
    saleId: string
    saleNumber: string | null
    total: number
  } | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string> | null>(
    null,
  )
  const [layawayDraft, setLayawayDraft] = useState<{
    customerId: string | null
    lines: CartLineState[]
    taxRate: string
    discount: string
    notes: string
    exempt: TaxExemption | null
  } | null>(null)

  function buildFormData(
    saleKind: 'retail' | 'layaway',
    customerId: string | null,
    lines: CartLineState[],
    taxRate: string,
    discount: string,
    notes: string,
    exempt: TaxExemption | null,
    extra?: LayawayScheduleSubmit,
  ): FormData {
    const fd = new FormData()
    fd.set('sale_kind', saleKind)
    if (customerId) fd.set('customer_id', customerId)
    // 'shop' = taxed by the shop's tax lines, per-item caps included (0095);
    // 'flat' = the clerk typed another rate; 'exempt' = no tax, and the sale
    // keeps the reason and the certificate number (0097).
    if (exempt) {
      fd.set('tax_rate', '0')
      fd.set('tax_mode', 'exempt')
      fd.set('tax_exempt_reason', exempt.reason)
      if (exempt.certificate) fd.set('tax_exempt_certificate', exempt.certificate)
    } else {
      fd.set('tax_rate', taxRate || '0')
      fd.set('tax_mode', taxModeFor(parseFloat(taxRate || '0') || 0, shopTax))
    }
    fd.set('discount_amount', discount || '0')
    if (notes) fd.set('notes', notes)
    fd.set('items_count', String(lines.length))
    lines.forEach((l, i) => {
      if (l.inventory_item_id) {
        fd.set(`item_${i}_inventory_item_id`, l.inventory_item_id)
      }
      fd.set(`item_${i}_description`, l.description)
      fd.set(`item_${i}_quantity`, l.quantity || '1')
      fd.set(`item_${i}_unit_price`, l.unit_price || '0')
      fd.set(`item_${i}_line_discount`, l.line_discount || '0')
    })
    if (extra) {
      fd.set('schedule_kind', extra.schedule_kind)
      fd.set('down_payment', extra.down_payment || '0')
      fd.set('down_payment_method', extra.down_tenders ? 'cash' : extra.down_payment_method)
      if (extra.down_tenders) fd.set('down_tenders', extra.down_tenders)
      if (extra.down_on_reader) fd.set('down_on_reader', '1')
      fd.set('first_payment_due', extra.first_payment_due)
      fd.set('final_due_date', extra.final_due_date)
      fd.set('cancellation_fee_pct', extra.cancellation_fee_pct || '0')
      if (extra.layaway_term_id) fd.set('layaway_term_id', extra.layaway_term_id)
      if (extra.tracking_number) fd.set('tracking_number', extra.tracking_number)
    }
    return fd
  }

  function onSubmitSale(
    customerId: string | null,
    lines: CartLineState[],
    taxRate: string,
    discount: string,
    notes: string,
    exempt: TaxExemption | null,
    tender: 'cash' | 'card' | 'split',
    card?: CardSlip,
    tendersJson?: string,
    storeCredit?: number,
  ) {
    setError(null)
    setFieldErrors(null)
    setLastSale(null)
    if (lines.length === 0) {
      setError(t.pos.errors.cartEmpty)
      return
    }
    const fd = buildFormData(
      'retail',
      customerId,
      lines,
      taxRate,
      discount,
      notes,
      exempt,
    )
    fd.set('tender', tender)
    // What goes on a card, for the store's ID check before the sale is written.
    fd.set(
      'card_amount',
      shownCardAmount({ total: cartTotal(lines, taxRate, discount, exempt), credit: storeCredit ?? 0, tender, tendersJson }).toFixed(2),
    )
    if (storeCredit && storeCredit > 0) fd.set('store_credit', storeCredit.toFixed(2))
    if (tender === 'split' && tendersJson) fd.set('tenders', tendersJson)
    if (tender === 'card' && card) {
      fd.set('card_last4', card.last4)
      fd.set('card_brand', card.brand)
      if (card.auth_code) fd.set('card_auth_code', card.auth_code)
    }
    startTransition(async () => {
      const res = await createSaleAction(fd)
      if (res.error) {
        setError(translateError(res.error, t))
        if (res.fieldErrors && Object.keys(res.fieldErrors).length > 0) {
          setFieldErrors(res.fieldErrors)
        }
        return
      }
      if (res.fieldErrors && Object.keys(res.fieldErrors).length > 0) {
        setFieldErrors(res.fieldErrors)
        return
      }
      if (res.completed) {
        setLastSale(res.completed)
        setPrintFor(res.completed)
        setCartKey((k) => k + 1)
        // Sold pieces drop out of the picker and quick sale stock counts.
        router.refresh()
        return
      }
      if (res.redirectTo) router.push(res.redirectTo)
    })
  }

  function onSaveAsLayaway(
    customerId: string | null,
    lines: CartLineState[],
    taxRate: string,
    discount: string,
    notes: string,
    exempt: TaxExemption | null,
  ) {
    setError(null)
    setFieldErrors(null)
    if (!customerId) {
      setError(t.pos.errors.customerRequiredForLayaway)
      return
    }
    if (lines.length === 0) {
      setError(t.pos.errors.cartEmpty)
      return
    }
    setLayawayDraft({ customerId, lines, taxRate, discount, notes, exempt })
  }

  async function submitLayaway(
    extra: LayawayScheduleSubmit,
  ): Promise<LayawayOpenResult> {
    if (!layawayDraft) return { error: 'no_draft' }
    const fd = buildFormData(
      'layaway',
      layawayDraft.customerId,
      layawayDraft.lines,
      layawayDraft.taxRate,
      layawayDraft.discount,
      layawayDraft.notes,
      layawayDraft.exempt,
      extra,
    )
    const res = await createSaleAction(fd)
    if (res.error) {
      if (res.fieldErrors && Object.keys(res.fieldErrors).length > 0) {
        setFieldErrors(res.fieldErrors)
      }
      return { error: translateError(res.error, t) }
    }
    if (res.fieldErrors && Object.keys(res.fieldErrors).length > 0) {
      setFieldErrors(res.fieldErrors)
      return { error: t.common.fixErrorsBelow }
    }
    // The down payment (or its rest) goes on the reader: the popup charges it
    // on the layaway just written, then opens the layaway page.
    if (res.reader && res.redirectTo) return { ok: true, reader: { ...res.reader, redirectTo: res.redirectTo } }
    if (res.redirectTo) router.push(res.redirectTo)
    return { ok: true }
  }

  /** The cart's total as the screen shows it (same math as layawayTotal). */
  function cartTotal(lines: CartLineState[], taxRate: string, discount: string, exempt: TaxExemption | null): number {
    return computeCartTotals({
      lines: lines.map((l) => ({ quantity: l.quantity, unit_price: l.unit_price, line_discount: l.line_discount })),
      discount: parseFloat(discount || '0') || 0,
      taxFraction: exempt ? 0 : parseFloat(taxRate || '0') || 0,
      shop: exempt ? null : shopTax,
    }).total
  }

  const layawayTotal = layawayDraft
    ? computeCartTotals({
        lines: layawayDraft.lines.map((l) => ({
          quantity: l.quantity,
          unit_price: l.unit_price,
          line_discount: l.line_discount,
        })),
        discount: parseFloat(layawayDraft.discount || '0') || 0,
        taxFraction: parseFloat(layawayDraft.taxRate || '0') || 0,
        // An exempt layaway owes no tax (its taxRate is already '0').
        shop: layawayDraft.exempt ? null : shopTax,
      }).total
    : 0

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-4">
      {/* No breadcrumb on screen (Eddy, 2026-11-26); the heading stays for
          screen readers. */}
      <h1 className="sr-only">{t.pos.sale.new}</h1>

      {lastSale ? (
        <div
          role="status"
          className="flex flex-wrap items-center gap-3 rounded-xl border border-success/40 bg-success/5 px-4 py-3 text-sm text-foreground"
        >
          <span className="flex-1">
            {(lastSale.tender === 'card'
              ? t.pos.sale.completedBannerCard
              : lastSale.tender === 'cash'
                ? t.pos.sale.completedBannerCash
                : t.pos.sale.completedBannerPaid)
              .replace('{number}', lastSale.saleNumber ?? '')
              .replace('{total}', formatMoney(lastSale.total))}
            {lastSale.tip ? ` ${t.pos.sale.tipCollected.replace('{amount}', formatMoney(lastSale.tip))}` : ''}
            {lastSale.change ? ` ${t.tenders.changeDue.replace('{amount}', formatMoney(lastSale.change))}` : ''}
          </span>
          <button
            type="button"
            onClick={() => setPrintFor(lastSale)}
            className="inline-flex h-11 items-center gap-1 font-semibold text-blue hover:text-blue-2 hover:underline"
          >
            <Printer size={16} weight="bold" />
            {t.pos.sale.receiptCopy}
          </button>
          <Link
            href={`/pos/sales/${lastSale.saleId}`}
            className="inline-flex h-11 items-center font-semibold text-blue hover:text-blue-2 hover:underline"
          >
            {t.pos.sale.viewSale}
          </Link>
          <button
            type="button"
            onClick={() => setLastSale(null)}
            className="inline-flex h-11 items-center px-2 text-muted hover:text-foreground"
            aria-label={t.pos.sale.dismiss}
          >
            ×
          </button>
        </div>
      ) : null}

      {!error && fieldErrors && Object.keys(fieldErrors).length > 0 ? (
        <div className="rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">
          {t.common.fixErrorsBelow}
        </div>
      ) : null}

      <Cart
        shopTax={shopTax}
        key={cartKey}
        inventory={inventory}
        initialCustomerId={initialCustomerId}
        onSubmitSale={onSubmitSale}
        onSaveAsLayaway={onSaveAsLayaway}
        busy={pending}
        error={error}
        quickSales={quickSales}
        quickSaleLayout={quickSaleLayout}
        canEditQuickSales={canEditQuickSales}
        canAddOutOfStock={canAddOutOfStock}
        reader={reader}
        stripeTestMode={stripeTestMode}
        paymentTypes={paymentTypes}
        onStartReaderCharge={async (customerId, lines, taxRate, discount, notes, exempt, tendersJson, storeCredit) => {
          setError(null)
          setLastSale(null)
          const fd = buildFormData('retail', customerId, lines, taxRate, discount, notes, exempt)
          // Split: the other tenders are booked first; the reader takes the rest.
          if (tendersJson) fd.set('tenders', tendersJson)
          // Store credit is spent first; the reader takes what it leaves.
          if (storeCredit && storeCredit > 0) fd.set('store_credit', storeCredit.toFixed(2))
          fd.set(
            'card_amount',
            shownCardAmount({ total: cartTotal(lines, taxRate, discount, exempt), credit: storeCredit ?? 0, tender: 'reader', tendersJson }).toFixed(2),
          )
          return startReaderChargeAction(fd)
        }}
        onReaderApproved={(r) => {
          setLastSale({ ...r, tender: 'card' })
          setPrintFor(r)
          setCartKey((k) => k + 1)
          router.refresh()
        }}
        onOpenSale={(saleId) => router.push(`/pos/sales/${saleId}`)}
        // The card did not go through and nothing was paid: the sale is
        // withdrawn and the clerk stays here with the same cart.
        onReaderNotPaid={async (saleId) => {
          const r = await withdrawUnpaidReaderSaleAction(saleId)
          if (r.ok) router.refresh()
          return r.ok
        }}
      />

      {printFor ? (
        <PrintReceiptDialog
          saleId={printFor.saleId}
          saleNumber={printFor.saleNumber}
          total={printFor.total}
          onClose={() => setPrintFor(null)}
        />
      ) : null}

      {layawayDraft ? (
        <LayawayScheduleDialog
          customerId={layawayDraft.customerId}
          total={layawayTotal}
          terms={layawayTerms}
          canEditTerms={canEditLayawayTerms}
          timezone={timezone}
          onClose={() => setLayawayDraft(null)}
          onSubmit={submitLayaway}
          paymentTypes={paymentTypes}
          allowTenders
          reader={reader}
          testMode={stripeTestMode}
          onStartReader={startLayawayPaymentOnReaderAction}
          onLayawayOpened={(url) => router.push(url)}
        />
      ) : null}
    </div>
  )
}

function translateError(
  code: string,
  t: ReturnType<typeof useI18n>['t'],
): string {
  const errors = t.pos.errors as Record<string, string>
  // Store credit chosen in the Charge popup has its own wording.
  const credit = t.storeCredit.errors as Record<string, string>
  // The store's ID limit for card payments stays its code: the error box shows
  // <CardIdNotice> for it (patches/0284).
  return cardIdOr(code, errors[code] ?? credit[code] ?? errors.generic)
}
