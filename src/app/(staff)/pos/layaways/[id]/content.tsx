'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  ArrowLeft,
  CashRegister,
  Prohibit,
  Calendar,
  Printer,
} from '@phosphor-icons/react'
import { PrintReceiptDialog, ReceiptFormatDialog } from '@/components/pos/PrintReceiptDialog'
import { VoidLayawayPaymentDialog } from '@/components/pos/VoidLayawayPaymentDialog'
import { CustomerLinkPanel } from '@/components/comms/CustomerLinkPanel'
import { ensureLayawayLinkAction, newLayawayLinkAction, revokeLayawayLinkAction, sendLayawayLinkAction } from './link-actions'

const LAYAWAY_LINK_ACTIONS = {
  ensure: ensureLayawayLinkAction,
  renew: newLayawayLinkAction,
  revoke: revokeLayawayLinkAction,
  send: sendLayawayLinkAction,
}
import { PhotoViewer } from '@/components/uploads/PhotoViewer'
import { ItemPhotoThumb } from '@/components/uploads/ItemPhotoThumb'
import { useI18n } from '@/lib/i18n/context'
import { LayawayStatusBadge } from '@/components/pos/Badges'
import { LayawayPaymentDialog } from '@/components/pos/LayawayPaymentDialog'
import type { PaymentType } from '@/lib/pos/payment-types'
import { EnvelopeNumberEditor } from '@/components/envelope/EnvelopeNumberEditor'
import { CancelLayawayDialog } from '@/components/pos/CancelLayawayDialog'
import { SendReminderDialog } from '@/components/comms/SendReminderDialog'
import { manualSendAction } from '@/app/(staff)/settings/communications/actions'
import { addLayawayPaymentAction, cancelLayawayAction, cancelLayawayToCreditAction, moveLayawayPaymentsAction, startLayawayPaymentOnReaderAction } from './actions'
import { paymentMethodLabel } from '@/lib/pos/payment-method-label'
import { shopDateTime } from '@/lib/format/datetime'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import type {
  LayawayScheduleKind,
  LayawayStatus,
  PaymentMethod,
} from '@/types/database-aliases'

export type LayawayDetailView = {
  id: string
  tenant_id: string
  sale_id: string
  layaway_number: string
  /** The shop's envelope / tracking number (patches/0181), or null. */
  tracking_number: string | null
  sale_number: string | null
  /** The Lightspeed receipt it moved from (patches/0148), or null. */
  lightspeed: { receipt: string; date: string } | null
  status: LayawayStatus
  customer_id: string
  customer_name: string
  customer_phone: string | null
  total_due: number
  paid_total: number
  balance_remaining: number
  down_payment: number
  schedule_kind: LayawayScheduleKind
  first_payment_due: string | null
  final_due_date: string | null
  cancellation_fee_pct: number
  cancelled_at: string | null
  completed_at: string | null
  notes: string | null
  created_at: string
}

export type LayawayDetailItem = {
  id: string
  inventory_item_id: string | null
  description: string
  quantity: number
  unit_price: number
  line_total: number
  /** The inventory item's photos now (signed URLs), main first. */
  photoUrls: string[]
}

export type LayawayDetailPayment = {
  /** The shop's payment type it was taken as (Zelle…) and its reference (patches/0196). */
  type_name: string | null
  reference: string | null
  id: string
  amount: number
  payment_method: PaymentMethod
  notes: string | null
  occurred_at: string
  /** Paid together with other layaways of the customer (patches/0163). */
  payment_group_id: string | null
  /** Money moved to / from this other layaway (patches/0193). */
  moved_layaway_id: string | null
  /** A later row reverses this payment (patches/0164). */
  voided: boolean
  /** The Void button may show (layaway active, counter payment, not voided). */
  voidable: boolean
  /** On a reversal row: when the payment it voids was made. */
  reverses_occurred_at: string | null
  /** The other layaways this payment was made together with. */
  paid_with: string[]
}

export default function LayawayDetailContent({
  layaway,
  items,
  payments,
  canVoid,
  customerLink,
  autoPrint = false,
  counterReader = { reader: null, testMode: false },
  paymentTypes = [],
  otherLayaways = [],
  canCredit = false,
  canEditFee = false,
}: {
  /** 'pos.layaway_cancel_fee': may change the cancellation fee. */
  canEditFee?: boolean
  /** The customer's other active layaways (patches/0193: move payments on cancel). */
  otherLayaways?: Array<{ id: string; number: string; balance: number }>
  /** Cancel → store credit is offered (patches/0204): a customer + the module on. */
  canCredit?: boolean
  /** The shop's card reader, for Add payment (patches/0184). */
  counterReader?: { reader: { label: string | null } | null; testMode: boolean }
  /** The shop's active payment types (patches/0196). */
  paymentTypes?: PaymentType[]
  layaway: LayawayDetailView
  items: LayawayDetailItem[]
  payments: LayawayDetailPayment[]
  /** 'pos.layaway_void_payment' (patches/0191). */
  canVoid: boolean
  /** The customer page (/l/<token>, patches/0166), when one is live. */
  customerLink: string | null
  /** Arrived straight from creating the layaway — open the print dialog. */
  autoPrint?: boolean
}) {
  const { t } = useI18n()
  const router = useRouter()
  // Dates print in the shop's timezone, never the machine's (React #418).
  const timeZone = useShopTimeZone()
  const [showPrint, setShowPrint] = useState(autoPrint)
  const [showPay, setShowPay] = useState(false)

  function closePrint() {
    setShowPrint(false)
    // Drop ?print=1 so a reload doesn't ask again.
    if (autoPrint) router.replace(`/pos/layaways/${layaway.id}`, { scroll: false })
  }

  const [showCancel, setShowCancel] = useState(false)
  // Reprint of a combined receipt (layaways paid together).
  const [groupPrint, setGroupPrint] = useState<string | null>(null)
  const [voiding, setVoiding] = useState<LayawayDetailPayment | null>(null)
  const [showReminder, setShowReminder] = useState(false)

  const isActive = layaway.status === 'active'

  // The photo open in the viewer: which line, which of its photos. View
  // only — photos are changed on the item's inventory page.
  const [viewing, setViewing] = useState<{ item: number; index: number } | null>(null)
  const viewingPhotos = (viewing ? items[viewing.item]?.photoUrls ?? [] : []).map(
    (url) => ({ path: url, url, name: '' }),
  )
  const anyPhotos = items.some((it) => it.photoUrls.length > 0)

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <Link
          href="/pos/layaways"
          className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground"
        >
          <ArrowLeft size={14} weight="bold" />
          {t.pos.layaway.backToList}
        </Link>
        <LayawayStatusBadge status={layaway.status} />
      </div>

      {/* Header */}
      <div className="rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="text-xs uppercase tracking-wide text-muted">
              {t.pos.layaway.layawayNumber}
            </div>
            <h1 className="font-display font-mono text-2xl font-bold text-foreground">
              {layaway.layaway_number}
            </h1>
            <EnvelopeNumberEditor kind="layaway" id={layaway.id} value={layaway.tracking_number} />
            {layaway.lightspeed ? (
              <div className="mt-1 text-sm font-semibold text-foreground">
                {t.pos.layaway.lightspeedReceipt
                  .replace('{n}', layaway.lightspeed.receipt)
                  .replace('{date}', layaway.lightspeed.date)}
              </div>
            ) : null}
            <Link
              href={`/pos/sales/${layaway.sale_id}`}
              className="mt-1 inline-block text-xs text-muted underline"
            >
              {t.pos.sale.saleNumber} {layaway.sale_number ?? ''} →
            </Link>
          </div>
          <div className="min-w-[200px]">
            <div className="text-xs uppercase tracking-wide text-muted">
              {t.pos.sale.customer}
            </div>
            <Link
              href={`/customers/${layaway.customer_id}`}
              className="text-base font-semibold text-foreground hover:underline"
            >
              {layaway.customer_name}
            </Link>
            <div className="text-xs text-muted">
              {layaway.customer_phone ?? '—'}
            </div>
          </div>
          <div>
            <div className="text-xs uppercase tracking-wide text-muted">
              {t.pos.layaway.created}
            </div>
            <div className="font-mono text-sm text-foreground">
              {shopDateTime(layaway.created_at, timeZone)}
            </div>
          </div>
        </div>
      </div>

      {/* Action row */}
      <div className="flex flex-wrap items-center gap-2">
        {isActive ? (
          <button
            type="button"
            onClick={() => setShowPay(true)}
            className="inline-flex items-center gap-1 rounded-md bg-gold px-3 py-2 text-sm font-medium text-navy hover:bg-gold-2"
          >
            <CashRegister size={14} weight="bold" />
            {t.pos.layaway.addPayment}
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => setShowReminder(true)}
          className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground hover:bg-background hover:text-foreground"
        >
          {t.comms.sendReminderButton}
        </button>
        {isActive ? (
          <button
            type="button"
            onClick={() => setShowCancel(true)}
            className="inline-flex items-center gap-1 rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm font-medium text-danger hover:bg-danger/10"
          >
            <Prohibit size={14} weight="bold" />
            {t.pos.layaway.cancel}
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => setShowPrint(true)}
          className="ml-auto inline-flex items-center gap-1 rounded-md border border-border bg-card px-3 py-2 text-sm font-medium text-foreground hover:bg-background hover:text-foreground"
        >
          <Printer size={14} weight="bold" />
          {t.pos.sale.receiptCopy}
        </button>
      </div>
      {showPrint ? (
        <PrintReceiptDialog
          saleId={layaway.sale_id}
          saleNumber={null}
          layawayNumber={layaway.layaway_number}
          total={layaway.total_due}
          onClose={closePrint}
        />
      ) : null}
      {showReminder ? (
        <SendReminderDialog
          customerId={layaway.customer_id}
          customerName={layaway.customer_name}
          allowedKinds={[
            'layaway_payment_due',
            'layaway_overdue',
            'layaway_completed',
            'custom',
          ]}
          defaultKind={
            layaway.status === 'completed'
              ? 'layaway_completed'
              : 'layaway_payment_due'
          }
          related={{ layawayId: layaway.id }}
          onClose={() => setShowReminder(false)}
          action={manualSendAction}
        />
      ) : null}

      {/* Totals */}
      <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-card p-4 lg:grid-cols-4">
        <Stat label={t.pos.sale.total} value={fmtMoney(layaway.total_due)} />
        <Stat
          label={t.pos.layaway.paidTotal}
          value={fmtMoney(layaway.paid_total)}
        />
        <Stat
          label={t.pos.layaway.balanceRemaining}
          value={fmtMoney(layaway.balance_remaining)}
          tone={layaway.balance_remaining > 0 ? 'warning' : 'neutral'}
          bold
        />
        <Stat
          label={t.pos.layaway.firstPaymentDue}
          value={layaway.first_payment_due ?? '—'}
        />
      </div>

      {/* Schedule preview */}
      <section className="rounded-xl border border-border bg-card p-4">
        <header className="mb-2 flex items-center gap-2">
          <Calendar size={14} weight="regular" className="text-muted" />
          <h2 className="text-sm font-semibold text-foreground">
            {t.pos.layaway.schedulePreview}
          </h2>
        </header>
        <dl className="grid grid-cols-2 gap-3 text-xs lg:grid-cols-4">
          <div>
            <dt className="text-muted">{t.pos.layaway.schedule}</dt>
            <dd className="text-foreground">
              {scheduleLabel(layaway.schedule_kind, t)}
            </dd>
          </div>
          <div>
            <dt className="text-muted">{t.pos.layaway.downPayment}</dt>
            <dd className="font-mono text-foreground">
              {fmtMoney(layaway.down_payment)}
            </dd>
          </div>
          <div>
            <dt className="text-muted">{t.pos.layaway.finalDue}</dt>
            <dd className="font-mono text-foreground">
              {layaway.final_due_date ?? '—'}
            </dd>
          </div>
          <div>
            <dt className="text-muted">{t.pos.layaway.cancellationFeePct}</dt>
            <dd className="font-mono text-foreground">
              {(layaway.cancellation_fee_pct * 100).toFixed(2)}%
            </dd>
          </div>
        </dl>
      </section>

      {/* Items */}
      <section className="overflow-hidden rounded-xl border border-border bg-card">
        <header className="border-b border-border px-3 py-2">
          <h2 className="text-sm font-semibold text-foreground">
            {t.pos.sale.itemsTitle}
          </h2>
          <p className="text-xs text-muted">{t.pos.layaway.itemsHeldHelp}</p>
        </header>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted">
              {anyPhotos ? <th className="w-16 px-3 py-2" aria-hidden /> : null}
              <th className="px-3 py-2">{t.pos.cart.itemDescription}</th>
              <th className="px-3 py-2 text-right">{t.pos.cart.qty}</th>
              <th className="px-3 py-2 text-right">{t.pos.cart.unitPrice}</th>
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
                <td className="px-3 py-2 text-foreground">
                  {it.inventory_item_id ? (
                    <Link href={`/inventory/${it.inventory_item_id}`} className="hover:underline">
                      {it.description}
                    </Link>
                  ) : (
                    it.description
                  )}
                </td>
                <td className="px-3 py-2 text-right font-mono text-foreground">
                  {it.quantity}
                </td>
                <td className="px-3 py-2 text-right font-mono text-foreground">
                  {fmtMoney(it.unit_price)}
                </td>
                <td className="px-3 py-2 text-right font-mono text-foreground">
                  {fmtMoney(it.line_total)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {layaway.customer_id ? (
        <CustomerLinkPanel
          ownerId={layaway.id}
          initialLink={customerLink}
          actions={LAYAWAY_LINK_ACTIONS}
          labels={t.pos.layaway.customerLink}
        />
      ) : null}

      {/* Payments */}
      <section className="overflow-hidden rounded-xl border border-border bg-card">
        <header className="border-b border-border px-3 py-2">
          <h2 className="text-sm font-semibold text-foreground">
            {t.pos.layaway.paymentsHistory}
          </h2>
        </header>
        {payments.length === 0 ? (
          <div className="px-3 py-6 text-center text-sm text-muted">
            {t.pos.sale.noPayments}
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {payments.map((p) => (
              <li
                key={p.id}
                className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
              >
                <div className="flex-1">
                  <div
                    className={`font-mono ${p.amount < 0 ? 'text-danger' : 'text-foreground'}`}
                  >
                    {fmtMoney(p.amount)}
                  </div>
                  <div className="text-xs text-muted">
                    {shopDateTime(p.occurred_at, timeZone)}
                  </div>
                  {p.reverses_occurred_at ? (
                    <div className="text-xs text-danger">
                      {t.pos.layaway.voidRow.replace('{date}', shopDateTime(p.reverses_occurred_at, timeZone))}
                    </div>
                  ) : null}
                  {p.notes ? (
                    <div className="text-xs text-muted">{p.notes}</div>
                  ) : null}
                </div>
                {p.voided ? (
                  <span className="rounded-full border border-danger/40 bg-danger/5 px-2 py-0.5 text-xs font-semibold text-danger">
                    {t.pos.layaway.voided}
                  </span>
                ) : null}
                {canVoid && p.voidable ? (
                  <button
                    type="button"
                    onClick={() => setVoiding(p)}
                    className="inline-flex items-center gap-1 text-xs text-danger hover:underline"
                  >
                    <Prohibit size={12} weight="bold" />
                    {t.pos.layaway.voidPayment}
                  </button>
                ) : null}
                {p.payment_group_id ? (
                  <button
                    type="button"
                    onClick={() => setGroupPrint(p.payment_group_id)}
                    className="inline-flex items-center gap-1 text-xs text-blue hover:underline"
                  >
                    <Printer size={12} weight="bold" />
                    {t.pos.layaway.printCombined}
                  </button>
                ) : null}
                <span className="rounded-full border border-border bg-background px-2 py-0.5 text-xs text-foreground">
                  {p.type_name ?? paymentMethodLabel(p.payment_method, t)}
                  {p.reference ? ` #${p.reference}` : ''}
                </span>
                {p.moved_layaway_id ? (
                  <Link href={`/pos/layaways/${p.moved_layaway_id}`} className="text-xs text-blue hover:underline">
                    {t.pos.layaway.move.openOther}
                  </Link>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      {showPay ? (
        <LayawayPaymentDialog
          layawayId={layaway.id}
          balance={layaway.balance_remaining}
          onClose={() => setShowPay(false)}
          onSubmit={addLayawayPaymentAction}
          reader={counterReader.reader}
          testMode={counterReader.testMode}
          onStartReader={startLayawayPaymentOnReaderAction}
          paymentTypes={paymentTypes}
          // A payment is money in hand, same as a sale: offer its receipt
          // (after the change was handed back).
          onPaid={() => setShowPrint(true)}
        />
      ) : null}
      {voiding ? (
        <VoidLayawayPaymentDialog payment={voiding} reopens={layaway.status === 'completed'} onClose={() => setVoiding(null)} />
      ) : null}
      {groupPrint ? (
        <ReceiptFormatDialog
          body={t.pos.layaway.printCombined}
          urlFor={(format) => `/api/print/layaway-payments/${groupPrint}?format=${format}`}
          onClose={() => setGroupPrint(null)}
        />
      ) : null}
      {showCancel ? (
        <CancelLayawayDialog
          layawayId={layaway.id}
          paidTotal={layaway.paid_total}
          cancellationFeePct={layaway.cancellation_fee_pct}
          onClose={() => setShowCancel(false)}
          onSubmit={cancelLayawayAction}
          otherLayaways={otherLayaways}
          canEditFee={canEditFee}
          onMove={async (fd) => {
            const r = await moveLayawayPaymentsAction(fd)
            if (r.ok) router.push(`/pos/layaways/${r.toLayawayId}`)
            return r.ok ? { ok: true } : { error: r.error }
          }}
          onCredit={
            canCredit
              ? async (fd) => {
                  const r = await cancelLayawayToCreditAction(fd)
                  if (r.ok) router.refresh()
                  return r.ok ? { ok: true } : { error: r.error }
                }
              : undefined
          }
        />
      ) : null}
      <PhotoViewer
        photos={viewingPhotos}
        index={viewing?.index ?? null}
        onIndex={(i) => setViewing(i == null || !viewing ? null : { ...viewing, index: i })}
      />
    </div>
  )
}

function scheduleLabel(
  k: LayawayScheduleKind,
  t: ReturnType<typeof useI18n>['t'],
): string {
  switch (k) {
    case 'weekly':
      return t.pos.layaway.scheduleWeekly
    case 'biweekly':
      return t.pos.layaway.scheduleBiweekly
    case 'monthly':
      return t.pos.layaway.scheduleMonthly
    case 'custom':
      return t.pos.layaway.scheduleCustom
  }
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
