'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import {
  ArrowLeft,
  ArrowsClockwise,
  CashRegister,
  CheckCircle,
  Lock,
  LockOpen,
  Printer,
  Prohibit,
  CreditCard,
  Globe,
} from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import {
  CardPresentBadge,
  SaleStatusBadge,
} from '@/components/pos/Badges'
import { AddPaymentDialog } from '@/components/pos/AddPaymentDialog'
import type { PaymentType } from '@/lib/pos/payment-types'
import { cardSummary, type CardBrand } from '@/lib/pos/card'
import { paymentMethodLabel } from '@/lib/pos/payment-method-label'
import { ClientTime } from '@/components/ClientTime'
import { cancelReaderChargeAction, readerChargeStatusAction } from '../new/reader-actions'
import { isTaxExemptReason, type SaleTaxLine } from '@/lib/pos/sales-tax'
import { isReturnableSaleStatus } from '@/lib/pos/returns'
import { receiptSubtotal } from '@/lib/pos/receipt-thermal'
import { VoidSaleDialog } from '@/components/pos/VoidSaleDialog'
import { PrintReceiptDialog } from '@/components/pos/PrintReceiptDialog'
import { PhotoViewer } from '@/components/uploads/PhotoViewer'
import { ItemPhotoThumb } from '@/components/uploads/ItemPhotoThumb'
import PosRedemptionBlock, {
  type RedemptionEventView,
} from '@/components/loyalty/PosRedemptionBlock'
import PosStoreCreditBlock, {
  type StoreCreditRedemptionView,
} from '@/components/store-credit/PosStoreCreditBlock'
import {
  addPaymentAction,
  completeSaleAction,
  confirmCardPaymentAction,
  voidSaleAction,
} from './actions'
import type {
  CardPresentStatus,
  PaymentMethod,
  SaleKind,
  SaleStatus,
} from '@/types/database-aliases'
import { shortDateTime } from '@/lib/format/money'
import { useShopTimeZone } from '@/lib/format/shop-time-context'

export type SaleDetailView = {
  id: string
  tenant_id: string
  sale_number: string
  sale_kind: SaleKind
  status: SaleStatus
  customer_id: string | null
  customer_name: string | null
  customer_phone: string | null
  customer_email: string | null
  subtotal: number
  tax_amount: number
  tax_rate: number
  tax_lines: SaleTaxLine[]
  tax_exempt: { reason: string; certificate: string | null } | null
  discount_amount: number
  total: number
  paid_total: number
  returned_total: number
  balance: number
  notes: string | null
  is_locked: boolean
  completed_at: string | null
  created_at: string
  /** Imported from Lightspeed (patches/0145): no void / return here. */
  imported: boolean
  /** Why / when / who voided (patches/0088). */
  void_reason: string | null
  voided_at: string | null
  voided_by_name: string | null
}

/** The online order this sale was booked from (online_order_settle), if any. */
export type SaleOnlineOrigin = {
  orderId: string
  orderNumber: string
  /** 'site' = a shop's own website, 'store' = Sol's online store, 'live' = a live sale. */
  source: 'site' | 'store' | 'live'
  /** The website's name in Settings → Websites (source 'site'). */
  siteName: string | null
  fulfillment: 'pickup' | 'ship'
}

export type SaleDetailItem = {
  id: string
  inventory_item_id: string | null
  description: string
  quantity: number
  unit_price: number
  line_discount: number
  line_total: number
  position: number
  returned_qty: number
  /** The inventory item's photos now (signed URLs), main first. */
  photoUrls: string[]
}

export type SaleDetailPayment = {
  /** The shop's payment type it was taken as (Zelle…) and its reference (patches/0196). */
  type_name: string | null
  reference: string | null
  id: string
  amount: number
  payment_method: PaymentMethod
  card_present_status: CardPresentStatus
  stripe_payment_intent_id: string | null
  reader_id: string | null
  notes: string | null
  occurred_at: string
  /** 'reader' | 'external' | null (patches/0085). */
  card_entry: string | null
  card_last4: string | null
  card_brand: string | null
  card_auth_code: string | null
  /** Tip added on the card reader — charged on top of `amount` (patches/0096). */
  tip_amount: number
  /** Name of the employee the tip belongs to; null when unknown or no tip. */
  tip_employee: string | null
}

export type SaleDetailLoyalty = {
  enabled: boolean
  customerFirstName: string
  customerBalance: number
  redemptionRate: number
  redemptionsOnThisSale: RedemptionEventView[]
}

export type SaleDetailStoreCredit = {
  enabled: boolean
  customerFirstName: string
  balance: number
  redemptionsOnThisSale: StoreCreditRedemptionView[]
}

export default function SaleDetailContent({
  sale,
  items,
  payments,
  layawayId,
  loyalty,
  storeCredit,
  canConfirmCard,
  canReturn = false,
  paymentTypes = [],
  onlineOrigin = null,
}: {
  /** Booked from an online order: shown as a note under the header. */
  onlineOrigin?: SaleOnlineOrigin | null
  /** May issue a return: 'pos.sell', or 'pos.layaway_cancel' for a layaway (returnPermission). */
  canReturn?: boolean
  /** The shop's active payment types (patches/0196): Add payment. */
  paymentTypes?: PaymentType[]
  sale: SaleDetailView
  items: SaleDetailItem[]
  payments: SaleDetailPayment[]
  layawayId: string | null
  loyalty: SaleDetailLoyalty
  storeCredit: SaleDetailStoreCredit
  /** owner / manager / chain_admin — may vouch that a card was approved. */
  canConfirmCard: boolean
}) {
  const timeZone = useShopTimeZone()
  const { t } = useI18n()
  const sub = receiptSubtotal({ subtotal: sale.subtotal, items })
  const [showPay, setShowPay] = useState(false)
  const [showVoid, setShowVoid] = useState(false)
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)

  const isOpen = sale.status === 'open'
  const isCompleted = sale.status === 'completed'
  const isVoided = sale.status === 'voided'

  function complete() {
    setError(null)
    startTransition(async () => {
      const res = await completeSaleAction(sale.id)
      if (res.error) setError(translateError(res.error, t))
    })
  }

  // A pending reader charge (patches/0086): read it from Stripe now — an
  // approval settles it and completes the sale — or cancel it.
  function checkReader(salePaymentId: string) {
    setError(null)
    setNote(null)
    startTransition(async () => {
      const r = await readerChargeStatusAction(salePaymentId)
      if (r.state === 'declined') {
        setError(r.message ? t.pos.card.readerDeclined.replace('{message}', r.message) : t.pos.card.readerDeclinedGeneric)
      } else if (r.state === 'waiting') {
        setNote(t.pos.card.readerStillWaiting)
      } else if (r.state === 'error') {
        setError(translateError(r.error, t))
      }
    })
  }

  function cancelReader(salePaymentId: string) {
    setError(null)
    setNote(null)
    startTransition(async () => {
      const r = await cancelReaderChargeAction(salePaymentId)
      if (!r.ok) setError(translateError(r.error ?? 'generic', t))
    })
  }

  function markCard(salePaymentId: string) {
    setError(null)
    startTransition(async () => {
      const res = await confirmCardPaymentAction(salePaymentId)
      if (res.error) setError(translateError(res.error, t))
    })
  }

  // "Print the receipt?" pops up on its own when a payment made on this page
  // completes the sale (add payment, reader approval, manager confirm,
  // Complete sale) — the status flips open → completed after the refresh.
  const [showPrint, setShowPrint] = useState(false)
  const prevStatus = useRef(sale.status)
  useEffect(() => {
    if (prevStatus.current === 'open' && sale.status === 'completed') setShowPrint(true)
    prevStatus.current = sale.status
  }, [sale.status])

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <Link
          href="/sessions"
          className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground"
        >
          <ArrowLeft size={14} weight="bold" />
          {t.pos.backToList}
        </Link>
        <div className="flex items-center gap-2">
          {sale.is_locked ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2 py-0.5 text-xs font-medium text-foreground">
              <Lock size={12} weight="bold" />
              {t.repair.detail.lockedBadge}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full border border-warning/30 bg-warning/5 px-2 py-0.5 text-xs font-medium text-warning">
              <LockOpen size={12} weight="bold" />
              {t.repair.detail.unlockedBadge}
            </span>
          )}
          <SaleStatusBadge status={sale.status} />
        </div>
      </div>

      {isVoided ? (
        <div role="note" className="rounded-xl border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-foreground">
          <div className="font-semibold text-danger">
            {t.pos.sale.voidedBanner.replace('{who}', sale.voided_by_name ?? '—')}
            {sale.voided_at ? (
              <span className="font-normal text-muted">
                {' · '}
                <ClientTime iso={sale.voided_at} />
              </span>
            ) : null}
          </div>
          <div className="mt-1">
            <span className="text-muted">{t.pos.sale.voidReasonLabel}:</span>{' '}
            {sale.void_reason ?? t.pos.sale.voidReasonMissing}
          </div>
        </div>
      ) : null}

      {onlineOrigin ? (
        <div role="note" className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-info/30 bg-info/5 px-4 py-3 text-sm text-foreground">
          <Globe size={16} weight="bold" className="shrink-0 text-info" />
          <span>
            {(onlineOrigin.source === 'site'
              ? t.pos.sale.onlineFromSite.replace('{site}', onlineOrigin.siteName ?? t.pos.sale.onlineSiteUnnamed)
              : onlineOrigin.source === 'live'
                ? t.pos.sale.onlineFromLive
                : t.pos.sale.onlineFromStore
            ).replace('{order}', onlineOrigin.orderNumber)}
            {' · '}
            {onlineOrigin.fulfillment === 'ship' ? t.pos.sale.onlineShip : t.pos.sale.onlinePickup}
          </span>
          <Link href={`/pos/online-orders/${onlineOrigin.orderId}`} className="font-medium text-blue underline">
            {t.pos.sale.onlineOpenOrder} →
          </Link>
        </div>
      ) : null}

      {/* Header */}
      <div className="rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="text-xs uppercase tracking-wide text-muted">
              {t.pos.sale.saleNumber}
            </div>
            <h1 className="font-display font-mono text-2xl font-bold text-foreground">
              {sale.sale_number}
            </h1>
            <div className="mt-1 text-xs text-muted">
              {sale.sale_kind === 'layaway' ? t.pos.layaway.detail : null}
              {layawayId ? (
                <Link
                  href={`/pos/layaways/${layawayId}`}
                  className="ml-2 underline"
                >
                  {t.pos.layaway.detail} →
                </Link>
              ) : null}
            </div>
          </div>
          <div className="min-w-[200px]">
            <div className="text-xs uppercase tracking-wide text-muted">
              {t.pos.sale.customer}
            </div>
            {sale.customer_id ? (
              <Link
                href={`/customers/${sale.customer_id}`}
                className="text-base font-semibold text-foreground hover:underline"
              >
                {sale.customer_name ?? '—'}
              </Link>
            ) : (
              <div className="text-base font-semibold text-muted">
                {t.pos.sale.anonymous}
              </div>
            )}
            <div className="text-xs text-muted">
              {[sale.customer_phone, sale.customer_email]
                .filter(Boolean)
                .join(' · ') || '—'}
            </div>
          </div>
          <div>
            <div className="text-xs uppercase tracking-wide text-muted">
              {t.pos.sale.issuedOn}
            </div>
            <div className="font-mono text-sm text-foreground">
              {shortDateTime(sale.created_at, timeZone)}
            </div>
          </div>
          {sale.completed_at ? (
            <div>
              <div className="text-xs uppercase tracking-wide text-muted">
                {t.pos.sale.completedOn}
              </div>
              <div className="font-mono text-sm text-foreground">
                {shortDateTime(sale.completed_at, timeZone)}
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {error ? (
        <div className="rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">
          {error}
        </div>
      ) : null}

      {/* Action row */}
      <div className="flex flex-wrap items-center gap-2">
        {isOpen && sale.balance > 0 ? (
          <ActionButton
            label={t.pos.sale.addPayment}
            icon={<CashRegister size={14} weight="bold" />}
            onClick={() => setShowPay(true)}
            primary
          />
        ) : null}
        {isOpen && sale.balance <= 0.0001 ? (
          <ActionButton
            label={t.pos.sale.completeSale}
            icon={<CheckCircle size={14} weight="bold" />}
            onClick={complete}
            disabled={pending}
            tone="success"
            primary
          />
        ) : null}
        {sale.imported ? (
          <span className="inline-flex items-center rounded-md border border-border bg-background px-3 py-2 text-xs font-semibold text-text-secondary">
            {t.pos.sale.importedNote}
          </span>
        ) : null}
        {isReturnableSaleStatus(sale.status) && canReturn ? (
          <Link
            href={`/pos/returns/new?sale=${sale.id}`}
            className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-3 py-2 text-sm font-medium text-foreground hover:bg-background hover:text-foreground"
          >
            <ArrowsClockwise size={14} weight="bold" />
            {t.pos.sale.issueReturn}
          </Link>
        ) : null}
        {!isVoided && !sale.imported ? (
          <ActionButton
            label={t.pos.sale.voidSale}
            icon={<Prohibit size={14} weight="bold" />}
            onClick={() => setShowVoid(true)}
            tone="error"
          />
        ) : null}
        {isCompleted ? (
          <button
            type="button"
            onClick={() => setShowPrint(true)}
            className="ml-auto inline-flex items-center gap-1 rounded-md border border-border bg-card px-3 py-2 text-sm font-medium text-foreground hover:bg-background hover:text-foreground"
          >
            <Printer size={14} weight="bold" />
            {t.pos.sale.receiptCopy}
          </button>
        ) : null}
      </div>

      {/* Totals. Subtotal is before the items' own discounts, as on the
          receipt (receiptSubtotal); the rest is what the sale stored. */}
      <div
        className={`grid grid-cols-2 gap-3 rounded-xl border border-border bg-card p-4 ${
          sub.itemDiscounts > 0 ? 'lg:grid-cols-6' : 'lg:grid-cols-5'
        }`}
      >
        <Stat label={t.pos.sale.subtotal} value={fmtMoney(sub.subtotal)} />
        {sub.itemDiscounts > 0 ? (
          <Stat label={t.pos.sale.itemDiscounts} value={fmtMoney(-sub.itemDiscounts)} />
        ) : null}
        <Stat
          label={t.pos.sale.discount}
          value={fmtMoney(sale.discount_amount > 0 ? -sale.discount_amount : 0)}
        />
        <Stat label={t.pos.sale.tax} value={fmtMoney(sale.tax_amount)} />
        <Stat label={t.pos.sale.total} value={fmtMoney(sale.total)} bold />
        <Stat
          label={t.pos.sale.balance}
          value={fmtMoney(sale.balance)}
          tone={sale.balance > 0 ? 'warning' : 'neutral'}
        />
      </div>

      {/* Why no tax was charged, or the tax by who it is collected for. */}
      {sale.tax_exempt ? (
        <p className="text-sm text-muted">
          <span className="font-semibold text-foreground">{t.salesTax.exempt.label}</span>
          {' — '}
          {isTaxExemptReason(sale.tax_exempt.reason)
            ? t.salesTax.exempt.reasons[sale.tax_exempt.reason]
            : sale.tax_exempt.reason}
          {sale.tax_exempt.certificate ? (
            <>
              {' · '}
              {t.salesTax.exempt.certificateShort}{' '}
              <span className="font-mono">{sale.tax_exempt.certificate}</span>
            </>
          ) : null}
        </p>
      ) : sale.tax_lines.length > 0 ? (
        <p className="text-sm text-muted">
          <span className="font-semibold text-foreground">{t.pos.sale.tax}</span>
          {': '}
          {sale.tax_lines.map((l) => `${l.label} ${fmtMoney(l.tax)}`).join(' · ')}
        </p>
      ) : null}

      {/* Loyalty redemption */}
      {loyalty.enabled && sale.customer_id && (
        <PosRedemptionBlock
          saleId={sale.id}
          customerFirstName={loyalty.customerFirstName}
          balance={loyalty.customerBalance}
          redemptionRate={loyalty.redemptionRate}
          saleStatus={sale.status}
          redemptionsOnThisSale={loyalty.redemptionsOnThisSale}
        />
      )}

      {/* Store credit tender */}
      {sale.customer_id &&
      (storeCredit.enabled || storeCredit.redemptionsOnThisSale.length > 0) ? (
        <PosStoreCreditBlock
          saleId={sale.id}
          customerFirstName={storeCredit.customerFirstName}
          balance={storeCredit.balance}
          balanceDue={sale.balance}
          saleStatus={sale.status}
          redemptionsOnThisSale={storeCredit.redemptionsOnThisSale}
        />
      ) : null}

      {/* Items */}
      <ItemsPanel items={items} />

      {/* Payments */}
      <PaymentsPanel
        payments={payments}
        onConfirmCard={markCard}
        canConfirmCard={canConfirmCard}
        onCheckReader={checkReader}
        onCancelReader={cancelReader}
        busy={pending}
        note={note}
      />

      {showPay ? (
        <AddPaymentDialog
          saleId={sale.id}
          defaultAmount={sale.balance}
          onClose={() => setShowPay(false)}
          onSubmit={addPaymentAction}
          paymentTypes={paymentTypes}
        />
      ) : null}
      {showPrint ? (
        <PrintReceiptDialog
          saleId={sale.id}
          saleNumber={sale.sale_number}
          total={sale.total}
          onClose={() => setShowPrint(false)}
        />
      ) : null}
      {showVoid ? (
        <VoidSaleDialog
          saleId={sale.id}
          onClose={() => setShowVoid(false)}
          onSubmit={voidSaleAction}
        />
      ) : null}
    </div>
  )
}

function ItemsPanel({ items }: { items: SaleDetailItem[] }) {
  const { t } = useI18n()
  // The photo open in the viewer: which line, which of its photos. View
  // only — photos are changed on the item's inventory page.
  const [viewing, setViewing] = useState<{ item: number; index: number } | null>(null)
  const viewingPhotos = (viewing ? items[viewing.item]?.photoUrls ?? [] : []).map(
    (url) => ({ path: url, url, name: '' }),
  )
  const anyPhotos = items.some((it) => it.photoUrls.length > 0)
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card">
      <header className="border-b border-border px-3 py-2">
        <h2 className="text-sm font-semibold text-foreground">
          {t.pos.sale.itemsTitle}
        </h2>
      </header>
      {items.length === 0 ? (
        <div className="px-3 py-6 text-center text-sm text-muted">
          {t.pos.sale.noItems}
        </div>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted">
              {anyPhotos ? <th className="w-16 px-3 py-2" aria-hidden /> : null}
              <th className="px-3 py-2">{t.pos.cart.itemDescription}</th>
              <th className="px-3 py-2 text-right">{t.pos.cart.qty}</th>
              <th className="px-3 py-2 text-right">{t.pos.cart.unitPrice}</th>
              <th className="px-3 py-2 text-right">
                {t.pos.cart.lineDiscount}
              </th>
              <th className="px-3 py-2 text-right">{t.pos.cart.lineTotal}</th>
            </tr>
          </thead>
          <tbody>
            {items.map((it, i) => (
              <tr key={it.id} className="border-b border-border/60">
                {anyPhotos ? (
                  <td className="px-3 py-1.5">
                    <ItemPhotoThumb
                      urls={it.photoUrls}
                      onOpen={() => setViewing({ item: i, index: 0 })}
                    />
                  </td>
                ) : null}
                <td className="px-3 py-2">
                  <div className="font-medium text-foreground">
                    {it.inventory_item_id ? (
                      <Link href={`/inventory/${it.inventory_item_id}`} className="hover:underline">
                        {it.description}
                      </Link>
                    ) : (
                      it.description
                    )}
                  </div>
                  {it.returned_qty > 0 ? (
                    <div className="text-xs text-muted">
                      {t.pos.cart.qty}{' '}
                      <span className="font-mono">
                        −{it.returned_qty}
                      </span>{' '}
                      ({t.pos.return.title})
                    </div>
                  ) : null}
                </td>
                <td className="px-3 py-2 text-right font-mono text-foreground">
                  {it.quantity}
                </td>
                <td className="px-3 py-2 text-right font-mono text-foreground">
                  {fmtMoney(it.unit_price)}
                </td>
                <td className="px-3 py-2 text-right font-mono text-foreground">
                  {fmtMoney(it.line_discount)}
                </td>
                <td className="px-3 py-2 text-right font-mono text-foreground">
                  {fmtMoney(it.line_total)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <PhotoViewer
        photos={viewingPhotos}
        index={viewing?.index ?? null}
        onIndex={(i) => setViewing(i == null || !viewing ? null : { ...viewing, index: i })}
      />
    </section>
  )
}

function PaymentsPanel({
  payments,
  onConfirmCard,
  canConfirmCard,
  onCheckReader,
  onCancelReader,
  busy,
  note,
}: {
  payments: SaleDetailPayment[]
  onConfirmCard: (id: string) => void
  canConfirmCard: boolean
  onCheckReader: (id: string) => void
  onCancelReader: (id: string) => void
  busy: boolean
  note: string | null
}) {
  const timeZone = useShopTimeZone()
  const { t } = useI18n()
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card">
      <header className="border-b border-border px-3 py-2">
        <h2 className="text-sm font-semibold text-foreground">
          {t.pos.sale.paymentsTitle}
        </h2>
      </header>
      {note ? (
        <p role="status" className="border-b border-border bg-info/5 px-3 py-2 text-sm text-foreground">
          {note}
        </p>
      ) : null}
      {payments.length === 0 ? (
        <div className="px-3 py-6 text-center text-sm text-muted">
          {t.pos.sale.noPayments}
        </div>
      ) : (
        <ul className="divide-y divide-border">
          {payments.map((p) => (
            <li
              key={p.id}
              className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm"
            >
              <div className="flex-1">
                <div className="font-mono text-foreground">{fmtMoney(p.amount)}</div>
                <div className="text-xs text-muted">
                  {shortDateTime(p.occurred_at, timeZone)}
                </div>
              </div>
              <span className="rounded-full border border-border bg-background px-2 py-0.5 text-xs text-foreground">
                {p.type_name ?? paymentMethodLabel(p.payment_method, t)}
                {p.reference ? ` #${p.reference}` : ''}
              </span>
              {p.payment_method === 'card' ? (
                <CardPresentBadge status={p.card_present_status} />
              ) : null}
              {p.card_entry === 'external' ? (
                <span className="rounded-full border border-border bg-background px-2 py-0.5 text-xs text-muted">
                  {t.pos.card.machineChip}
                </span>
              ) : null}
              {cardSummary(p, (b) => t.pos.card.brands[b as CardBrand] ?? b, t.pos.card.authShort) ? (
                <span className="basis-full font-mono text-xs text-muted">
                  {cardSummary(p, (b) => t.pos.card.brands[b as CardBrand] ?? b, t.pos.card.authShort)}
                </span>
              ) : null}
              {p.tip_amount > 0 ? (
                <span className="basis-full text-xs font-semibold text-foreground">
                  {t.pos.card.tipLine.replace('{amount}', fmtMoney(p.tip_amount))}
                  {p.tip_employee ? ` · ${p.tip_employee}` : ''}
                </span>
              ) : null}
              {p.payment_method === 'card' &&
              p.card_present_status === 'pending' ? (
                <>
                  {p.card_entry === 'reader' ? (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onCheckReader(p.id)}
                        className="inline-flex h-9 items-center gap-1 rounded-md bg-gold px-3 text-xs font-bold text-navy hover:bg-gold-2 disabled:opacity-45"
                      >
                        <CreditCard size={12} weight="bold" />
                        {t.pos.card.checkReader}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onCancelReader(p.id)}
                        className="inline-flex h-9 items-center rounded-md border border-border bg-card px-3 text-xs font-semibold text-danger hover:bg-background disabled:opacity-45"
                      >
                        {t.pos.card.cancelCharge}
                      </button>
                    </>
                  ) : null}
                  {canConfirmCard ? (
                    <button
                      type="button"
                      onClick={() => onConfirmCard(p.id)}
                      className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-xs font-medium text-foreground hover:bg-background"
                      title={t.pos.payment.confirmCardHelp}
                    >
                      <CreditCard size={12} weight="bold" />
                      {t.pos.payment.confirmCardApproved}
                    </button>
                  ) : null}
                  <span className="basis-full text-xs text-warning">
                    {t.pos.payment.cardPendingNote}
                  </span>
                </>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function ActionButton({
  label,
  icon,
  onClick,
  disabled,
  primary,
  tone,
}: {
  label: string
  icon: React.ReactNode
  onClick: () => void
  disabled?: boolean
  primary?: boolean
  tone?: 'success' | 'warning' | 'error'
}) {
  let cls =
    'inline-flex items-center gap-1 rounded-md border px-3 py-2 text-sm font-medium transition-colors disabled:opacity-50'
  if (primary && tone === 'success') {
    cls += ' border-success bg-success text-white hover:bg-success-deep'
  } else if (primary) {
    cls += ' border-gold bg-gold text-navy hover:bg-gold-2'
  } else if (tone === 'success') {
    cls += ' border-success/30 bg-success/5 text-success hover:bg-success/10'
  } else if (tone === 'warning') {
    cls += ' border-warning/30 bg-warning/5 text-warning hover:bg-warning/10'
  } else if (tone === 'error') {
    cls += ' border-danger/30 bg-danger/5 text-danger hover:bg-danger/10'
  } else {
    cls += ' border-border bg-card text-foreground hover:bg-background hover:text-foreground'
  }
  return (
    <button type="button" onClick={onClick} disabled={disabled} className={cls}>
      {icon}
      {label}
    </button>
  )
}

function Stat({
  label,
  value,
  bold,
  tone = 'neutral',
}: {
  label: string
  value: string
  bold?: boolean
  tone?: 'neutral' | 'warning'
}) {
  const tn = tone === 'warning' ? 'text-warning' : 'text-foreground'
  return (
    <div>
      <div className="text-xs uppercase tracking-wide text-muted">{label}</div>
      <div
        className={`font-mono ${bold ? 'text-base font-semibold' : 'text-sm'} ${tn}`}
      >
        {value}
      </div>
    </div>
  )
}

function fmtMoney(v: number): string {
  if (!isFinite(v)) return '—'
  return v.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
  })
}

function translateError(
  code: string,
  t: ReturnType<typeof useI18n>['t'],
): string {
  const errors = t.pos.errors as Record<string, string>
  return errors[code] ?? errors.generic
}
