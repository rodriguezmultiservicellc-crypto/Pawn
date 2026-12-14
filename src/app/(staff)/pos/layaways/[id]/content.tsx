'use client'

import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, ArrowsClockwise, CaretRight, CashRegister, CheckCircle, Prohibit, Printer, Warning } from '@phosphor-icons/react'
import { PrintReceiptDialog, ReceiptFormatDialog } from '@/components/pos/PrintReceiptDialog'
import { VoidLayawayPaymentDialog } from '@/components/pos/VoidLayawayPaymentDialog'
import { CustomerLinkPanel } from '@/components/comms/CustomerLinkPanel'
import { TextConsentAsk } from '@/components/comms/TextConsentAsk'
import { ensureLayawayLinkAction, newLayawayLinkAction, revokeLayawayLinkAction, sendLayawayLinkAction } from './link-actions'
import { PhotoViewer } from '@/components/uploads/PhotoViewer'
import { ItemPhotoThumb } from '@/components/uploads/ItemPhotoThumb'
import { useI18n } from '@/lib/i18n/context'
import { LayawayStatusBadge } from '@/components/pos/Badges'
import { LayawayPaymentDialog } from '@/components/pos/LayawayPaymentDialog'
import { Modal, Footer } from '@/components/pos/Modal'
import type { PaymentType } from '@/lib/pos/payment-types'
import { EnvelopeNumberEditor } from '@/components/envelope/EnvelopeNumberEditor'
import { CancelLayawayDialog } from '@/components/pos/CancelLayawayDialog'
import { RemoveLayawayItemsDialog } from '@/components/pos/RemoveLayawayItemsDialog'
import { isReturnableSaleStatus } from '@/lib/pos/returns'
import { SendReminderDialog } from '@/components/comms/SendReminderDialog'
import { manualSendAction } from '@/app/(staff)/settings/communications/actions'
import { addLayawayPaymentAction, cancelLayawayAction, cancelLayawayToCreditAction, moveLayawayPaymentsAction, previewRemoveItemsAction, removeLayawayItemsAction, startLayawayPaymentOnReaderAction } from './actions'
import { paymentMethodLabel } from '@/lib/pos/payment-method-label'
import { shopDate, shopDateTime } from '@/lib/format/datetime'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import { calendarDay, type ItemMath, type LayawayStatusView } from '@/lib/pos/layaway-detail'
import type { LayawayScheduleKind, LayawayStatus, PaymentMethod } from '@/types/database-aliases'

const LAYAWAY_LINK_ACTIONS = {
  ensure: ensureLayawayLinkAction,
  renew: newLayawayLinkAction,
  revoke: revokeLayawayLinkAction,
  send: sendLayawayLinkAction,
}

export type LayawayDetailView = {
  id: string
  tenant_id: string
  sale_id: string
  layaway_number: string
  /** The shop's envelope / tracking number (patches/0181), or null. */
  tracking_number: string | null
  sale_number: string | null
  /** The Lightspeed receipt a moved layaway came from; null otherwise. */
  lightspeed_receipt: string | null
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
  line_discount: number
  /** Returned on the paid-off sale (POS return). */
  returned_qty: number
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
  /** The Void button may show (counter payment, not voided, layaway not cancelled). */
  voidable: boolean
  /** Taken on the card reader: voiding it refunds the card through Stripe. */
  reader: boolean
  /** On a reversal row: when the payment it voids was made. */
  reverses_occurred_at: string | null
  /** The other layaways this payment was made together with. */
  paid_with: string[]
}

/** Items taken off while the layaway was open (patches/0210). */
export type LayawayRemoval = {
  id: string
  at: string
  refund: number
  refund_method: string | null
  lines: Array<{ description: string; quantity: number; amount: number }>
}

type Consent = 'yes' | 'no' | 'not_asked'

/**
 * The layaway page, driven by its status (Eddy, 2026-12-07,
 * layaway-detail-page-simplification.md): one status block, ONE filled
 * button, the item with its math, the payments, and Terms / Customer link /
 * Text messages folded away. The numbers are worked out on the server
 * (src/lib/pos/layaway-detail.ts) from what was stored.
 */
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
  statusView,
  itemMath,
  cancellation,
  downPaymentId,
  consent,
  hasPhone,
  messagesPanel,
  notesPanel,
  returnsPanel,
  canReturn = false,
  saleStatus = null,
  storeCreditOn = false,
  removals = [],
}: {
  /** 'pos.layaway_cancel': may return items (Eddy, 2026-12-09). */
  canReturn?: boolean
  /** The layaway's sale status: a paid-off one is returned on the return screen. */
  saleStatus?: string | null
  /** A customer + store credit on: the extra may go back as store credit. */
  storeCreditOn?: boolean
  removals?: LayawayRemoval[]
  /** Staff notes (patches/0206, server component). */
  notesPanel?: ReactNode
  /** The sale's returns + Undo (patches/0212, server component). */
  returnsPanel?: ReactNode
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
  statusView: LayawayStatusView
  itemMath: ItemMath
  cancellation: { refunded: number; toStoreCredit: number; moved: number; feeKept: number } | null
  downPaymentId: string | null
  /** The customer's answer about texts (rule 39). */
  consent: Consent
  hasPhone: boolean
  /** The Messages panel (server component), shown in the Text messages row. */
  messagesPanel: ReactNode
}) {
  const { t } = useI18n()
  const tl = t.pos.layaway
  const td = tl.page
  const router = useRouter()
  // Dates print in the shop's timezone, never the machine's (React #418).
  const timeZone = useShopTimeZone()
  const [showPrint, setShowPrint] = useState(autoPrint)
  const [showPay, setShowPay] = useState(false)
  const [showCancel, setShowCancel] = useState(false)
  // Reprint of a combined receipt (layaways paid together).
  const [groupPrint, setGroupPrint] = useState<string | null>(null)
  const [voiding, setVoiding] = useState<LayawayDetailPayment | null>(null)
  const [showReminder, setShowReminder] = useState(false)
  // "Send reminder" / "Send by text" while the customer was never asked
  // about texts: ask first, then go on (rule 39).
  const [consentGate, setConsentGate] = useState<(() => void) | null>(null)

  function closePrint() {
    setShowPrint(false)
    // Drop ?print=1 so a reload doesn't ask again.
    if (autoPrint) router.replace(`/pos/layaways/${layaway.id}`, { scroll: false })
  }

  function askConsentThen(go: () => void) {
    if (consent === 'not_asked' && hasPhone) setConsentGate(() => go)
    else go()
  }

  const open = statusView.kind === 'active' || statusView.kind === 'past_due'

  // Return items (Eddy, 2026-12-09). Open: they come off the layaway and the
  // payments stay (patches/0210); every item = a cancel. Paid off: the POS
  // return screen, with the picked lines filled in.
  const paidOff = !open && layaway.status === 'completed' && saleStatus != null && isReturnableSaleStatus(saleStatus)
  const returnable = canReturn && (open || paidOff)
  // An item is a line with a positive quantity (a Lightspeed credit line is not).
  const canPick = (it: LayawayDetailItem) => it.quantity > 0 && (open || it.returned_qty < it.quantity)
  const pickable = items.filter(canPick)
  const [picked, setPicked] = useState<string[]>([])
  const [showRemove, setShowRemove] = useState(false)
  const pickedItems = items.filter((it) => picked.includes(it.id))
  const returnHref = (ids: string[] | 'all') =>
    `/pos/returns/new?sale=${layaway.sale_id}&layaway=${layaway.id}${ids === 'all' ? '&all=1' : `&items=${ids.join(',')}`}`
  function returnAll() {
    if (open) setShowCancel(true)
    else router.push(returnHref('all'))
  }
  function returnPicked() {
    if (picked.length === 0) return
    if (open) {
      if (pickable.every((it) => picked.includes(it.id))) setShowCancel(true)
      else setShowRemove(true)
    } else router.push(returnHref(picked))
  }
  function togglePick(id: string) {
    setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]))
  }

  // The photo open in the viewer: which line, which of its photos.
  const [viewing, setViewing] = useState<{ item: number; index: number } | null>(null)
  const viewingPhotos = (viewing ? items[viewing.item]?.photoUrls ?? [] : []).map((url) => ({ path: url, url, name: '' }))

  const scheduleText = scheduleLabel(layaway.schedule_kind, t)
  const finalDue = calendarDay(layaway.final_due_date) || '—'

  return (
    <div className="mx-auto max-w-[880px] space-y-4">
      <Link href="/pos/layaways" className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
        <ArrowLeft size={14} weight="bold" />
        {tl.backToList}
      </Link>

      {/* 1. Header */}
      <section className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-border bg-card p-5">
        <div className="min-w-0">
          <div className="text-xs font-semibold uppercase tracking-wide text-muted">
            {td.label.replace('{n}', layaway.layaway_number)}
          </div>
          <h1 className="font-display text-2xl font-bold text-foreground">
            <Link href={`/customers/${layaway.customer_id}`} className="hover:underline">
              {layaway.customer_name}
            </Link>
          </h1>
          {layaway.customer_phone ? <div className="text-sm text-text-secondary">{layaway.customer_phone}</div> : null}
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-text-secondary">
            <EnvelopeNumberEditor kind="layaway" id={layaway.id} value={layaway.tracking_number} inline />
            <span aria-hidden>·</span>
            <Link href={`/pos/sales/${layaway.sale_id}`} className="text-blue hover:underline">
              {td.sale.replace('{n}', layaway.sale_number ?? '')}
            </Link>
            {layaway.lightspeed_receipt ? (
              <>
                <span aria-hidden>·</span>
                <span>{tl.lightspeedShort.replace('{n}', layaway.lightspeed_receipt)}</span>
              </>
            ) : null}
            <span aria-hidden>·</span>
            <span>{td.opened.replace('{date}', shopDate(layaway.created_at, timeZone))}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {open ? (
            <>
              <button type="button" onClick={() => setShowPay(true)} className={PRIMARY}>
                <CashRegister size={16} weight="bold" />
                {td.takePayment}
              </button>
              <button
                type="button"
                onClick={() => askConsentThen(() => setShowReminder(true))}
                className={statusView.kind === 'past_due' ? `${SECONDARY} border-warning text-warning font-bold` : SECONDARY}
              >
                {t.comms.sendReminderButton}
              </button>
              <button type="button" onClick={() => setShowPrint(true)} className={SECONDARY}>
                <Printer size={14} weight="bold" />
                {t.pos.sale.receiptCopy}
              </button>
              {canReturn ? (
                <button
                  type="button"
                  onClick={() => setShowCancel(true)}
                  className="inline-flex min-h-10 items-center gap-1 rounded-xl px-2 text-sm font-semibold text-danger hover:underline"
                >
                  <Prohibit size={14} weight="bold" />
                  {tl.cancel}
                </button>
              ) : null}
            </>
          ) : (
            <button type="button" onClick={() => setShowPrint(true)} className={PRIMARY}>
              <Printer size={16} weight="bold" />
              {t.pos.sale.receiptCopy}
            </button>
          )}
        </div>
      </section>

      {/* 2. Status block */}
      <StatusBlock view={statusView} cancellation={cancellation} />

      {/* 3. Item */}
      <section className="rounded-xl border border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3">
          <h2 className="text-sm font-bold text-foreground">
            {items.length > 1 ? td.items : td.item}
            {open ? <span className="font-normal text-text-secondary"> · {td.held}</span> : null}
          </h2>
          {returnable && pickable.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              {picked.length > 0 ? (
                <button type="button" onClick={returnPicked} className={SECONDARY}>
                  <ArrowsClockwise size={14} weight="bold" />
                  {td.returnSelected.replace('{n}', String(picked.length))}
                </button>
              ) : null}
              <button type="button" onClick={returnAll} className={SECONDARY}>
                <ArrowsClockwise size={14} weight="bold" />
                {td.returnAll}
              </button>
            </div>
          ) : null}
        </div>
        <div className="space-y-1 px-5 py-3 text-sm">
          {items.length > 1 ? (
            <table className="mb-2 w-full">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-muted">
                  <th className="py-1 pr-2">{t.pos.cart.itemDescription}</th>
                  <th className="px-2 py-1 text-right">{t.pos.cart.qty}</th>
                  <th className="hidden px-2 py-1 text-right sm:table-cell">{t.pos.cart.unitPrice}</th>
                  {returnable ? <th className="px-2 py-1 text-center">{td.returnCol}</th> : null}
                  <th className="py-1 pl-2 text-right">{td.total}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it, i) => (
                  <tr key={it.id} className="border-t border-border/60">
                    <td className="py-1.5 pr-2">
                      <ItemName item={it} onPhoto={() => setViewing({ item: i, index: 0 })} />
                    </td>
                    <td className="px-2 py-1.5 text-right font-mono">{it.quantity}</td>
                    <td className="hidden px-2 py-1.5 text-right font-mono sm:table-cell">{fmtMoney(it.unit_price)}</td>
                    {returnable ? (
                      <td className="px-2 py-1.5 text-center">
                        {canPick(it) ? (
                          <input
                            type="checkbox"
                            checked={picked.includes(it.id)}
                            onChange={() => togglePick(it.id)}
                            aria-label={`${td.returnCol}: ${it.description}`}
                            className="h-5 w-5 rounded border-border"
                          />
                        ) : it.quantity > 0 ? (
                          <span className="text-xs font-semibold text-text-secondary">{td.returned}</span>
                        ) : null}
                      </td>
                    ) : null}
                    <td className="whitespace-nowrap py-1.5 pl-2 text-right font-mono">{fmtMoney(itemMath.lines[i]?.gross ?? 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : items[0] ? (
            <MathRow
              label={
                <span className="inline-flex items-center gap-2">
                  <ItemName item={items[0]} onPhoto={() => setViewing({ item: 0, index: 0 })} />
                  <span className="font-mono text-text-secondary">× {items[0].quantity}</span>
                </span>
              }
              value={itemMath.lines[0]?.gross ?? 0}
            />
          ) : null}
          {itemMath.discount > 0 ? <MathRow label={td.discount} value={-itemMath.discount} /> : null}
          {itemMath.exempt ? <MathRow label={td.taxExempt} value={0} /> : null}
          {itemMath.tax.map((tx, i) => (
            <MathRow
              key={i}
              label={
                tx.name
                  ? `${tx.name}${tx.ratePct ? ` ${tx.ratePct}%` : ''}`
                  : tx.ratePct
                    ? td.salesTaxRate.replace('{pct}', tx.ratePct)
                    : td.salesTax
              }
              value={tx.amount}
            />
          ))}
          <div className="mt-1 border-t border-border pt-2">
            <MathRow label={<span className="font-bold">{td.total}</span>} value={itemMath.total} bold />
          </div>
        </div>
        {removals.length > 0 ? (
          <div className="border-t border-border px-5 py-3 text-sm">
            <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">{td.returnedItems}</div>
            <ul className="space-y-2">
              {removals.map((r) => (
                <li key={r.id}>
                  {r.lines.map((l, j) => (
                    <div key={j} className="flex justify-between gap-3 text-text-secondary">
                      <span className="min-w-0 truncate line-through">{l.description}{l.quantity !== 1 ? ` × ${l.quantity}` : ''}</span>
                      <span className="font-mono">{fmtMoney(l.amount)}</span>
                    </div>
                  ))}
                  <div className="text-xs text-muted">
                    {td.returnedOn.replace('{date}', shopDate(r.at, timeZone))}
                    {r.refund > 0 && r.refund_method
                      ? ` · ${td.returnedBack.replace('{amount}', fmtMoney(r.refund)).replace('{method}', r.refund_method === 'store_credit' ? t.pos.layaway.removeItems.storeCredit : r.refund_method === 'card' ? t.pos.layaway.removeItems.card : t.pos.layaway.removeItems.cash)}`
                      : ''}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>

      {returnsPanel}

      {/* 4. Payments */}
      <section className="rounded-xl border border-border bg-card">
        <h2 className="border-b border-border px-5 py-3 text-sm font-bold text-foreground">
          {td.payments.replace('{n}', String(payments.length))}
        </h2>
        {payments.length === 0 ? (
          <div className="px-5 py-6 text-center text-sm text-muted">{t.pos.sale.noPayments}</div>
        ) : (
          <ul className="divide-y divide-border">
            {payments.map((p) => {
              // "Card", not "Card (terminal)": the row only says how it was paid.
              const base = p.type_name ?? (p.payment_method === 'card' ? td.card : paymentMethodLabel(p.payment_method, t))
              const method = `${base}${p.reference ? ` #${p.reference}` : ''}`
              return (
                <li
                  key={p.id}
                  // The time and any note stay on hover (the import source, the void reason…).
                  title={[shopDateTime(p.occurred_at, timeZone), p.notes].filter(Boolean).join(' · ')}
                  className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-2.5 text-sm"
                >
                  <span className={`w-28 font-mono font-semibold ${p.amount < 0 ? 'text-danger' : 'text-foreground'}`}>
                    {fmtMoney(p.amount)}
                  </span>
                  <span className="w-24 font-mono text-text-secondary">{shopDate(p.occurred_at, timeZone)}</span>
                  <span className="flex-1 text-foreground">
                    {method}
                    {p.id === downPaymentId ? <span className="text-text-secondary"> · {td.downPayment}</span> : null}
                    {p.reverses_occurred_at ? (
                      <span className="text-danger"> · {tl.voidRow.replace('{date}', shopDate(p.reverses_occurred_at, timeZone))}</span>
                    ) : null}
                  </span>
                  {p.voided ? (
                    <span className="rounded-full border border-danger/40 bg-danger/5 px-2 py-0.5 text-xs font-semibold text-danger">
                      {tl.voided}
                    </span>
                  ) : null}
                  {p.moved_layaway_id ? (
                    <Link href={`/pos/layaways/${p.moved_layaway_id}`} className="text-xs text-blue hover:underline">
                      {tl.move.openOther}
                    </Link>
                  ) : null}
                  {p.payment_group_id ? (
                    <button
                      type="button"
                      onClick={() => setGroupPrint(p.payment_group_id)}
                      className="inline-flex items-center gap-1 text-xs text-blue hover:underline"
                    >
                      <Printer size={12} weight="bold" />
                      {tl.printCombined}
                    </button>
                  ) : null}
                  {canVoid && p.voidable ? (
                    <button
                      type="button"
                      onClick={() => setVoiding(p)}
                      className="inline-flex items-center gap-1 text-xs text-danger hover:underline"
                    >
                      <Prohibit size={12} weight="bold" />
                      {tl.voidPayment}
                    </button>
                  ) : null}
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {/* Staff notes (patches/0206) */}
      {notesPanel}

      {/* 5. Folded rows */}
      <section className="divide-y divide-border rounded-xl border border-border bg-card">
        <Fold title={td.terms} summary={open ? td.termsSummary.replace('{schedule}', scheduleText).replace('{date}', finalDue) : null}>
          <p className="text-sm text-foreground">
            {td.termsLine
              .replace('{schedule}', scheduleText)
              .replace('{down}', fmtMoney(layaway.down_payment))
              .replace('{date}', finalDue)
              .replace('{pct}', String(Math.round(layaway.cancellation_fee_pct * 10000) / 100))}
          </p>
        </Fold>
        {layaway.customer_id ? (
          <Fold title={td.customerLink} summary={null}>
            <CustomerLinkPanel
              ownerId={layaway.id}
              initialLink={customerLink}
              actions={LAYAWAY_LINK_ACTIONS}
              labels={tl.customerLink}
              bare
              confirmSend={askConsentThen}
            />
          </Fold>
        ) : null}
        <Fold title={td.messages} summary={td.consentSummary[consent]}>
          {messagesPanel}
        </Fold>
      </section>

      {/* Dialogs */}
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
          allowedKinds={['layaway_payment_due', 'layaway_overdue', 'custom']}
          defaultKind={statusView.kind === 'past_due' ? 'layaway_overdue' : 'layaway_payment_due'}
          related={{ layawayId: layaway.id }}
          onClose={() => setShowReminder(false)}
          action={manualSendAction}
        />
      ) : null}
      {consentGate ? (
        <Modal title={td.messages} onClose={() => setConsentGate(null)}>
          <p className="mb-3 text-sm text-foreground">{td.askFirst}</p>
          <TextConsentAsk customerId={layaway.customer_id} />
          <Footer>
            <button
              type="button"
              onClick={() => setConsentGate(null)}
              className="rounded-md border border-border bg-card px-4 py-2 text-sm text-foreground hover:bg-background"
            >
              {t.common.cancel}
            </button>
            <button
              type="button"
              onClick={() => {
                const go = consentGate
                setConsentGate(null)
                router.refresh()
                go()
              }}
              className={PRIMARY}
            >
              {td.continue}
            </button>
          </Footer>
        </Modal>
      ) : null}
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
          body={tl.printCombined}
          urlFor={(format) => `/api/print/layaway-payments/${groupPrint}?format=${format}`}
          onClose={() => setGroupPrint(null)}
        />
      ) : null}
      {showRemove ? (
        <RemoveLayawayItemsDialog
          layawayId={layaway.id}
          items={pickedItems.map((it) => ({ id: it.id, description: it.description, amount: itemMath.lines[items.indexOf(it)]?.gross ?? it.line_total }))}
          storeCreditOn={storeCreditOn}
          onClose={() => {
            setShowRemove(false)
            setPicked([])
            router.refresh()
          }}
          onPreview={previewRemoveItemsAction}
          onSubmit={removeLayawayItemsAction}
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

const PRIMARY =
  'inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-gold px-4 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg'
const SECONDARY =
  'inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-sm font-semibold text-foreground hover:bg-background'

/** The one thing to know about the layaway right now. */
function StatusBlock({
  view,
  cancellation,
}: {
  view: LayawayStatusView
  cancellation: { refunded: number; toStoreCredit: number; moved: number; feeKept: number } | null
}) {
  const { t } = useI18n()
  const td = t.pos.layaway.page
  const timeZone = useShopTimeZone()

  if (view.kind === 'active' || view.kind === 'past_due') {
    const pct = view.total > 0 ? Math.min(100, Math.max(0, (view.paid / view.total) * 100)) : 0
    const late = view.kind === 'past_due'
    return (
      <section className={`rounded-xl border bg-card p-5 ${late ? 'border-danger/40' : 'border-border'}`}>
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <span className="text-3xl font-bold text-foreground">
            {td.left.split('{amount}').map((part, i) =>
              i === 0 ? part : (
                <span key={i}>
                  <span className="font-mono">{fmtMoney(view.left)}</span>
                  {part}
                </span>
              ),
            )}
          </span>
          {view.nextDue ? (
            late ? (
              <span className="inline-flex items-center gap-1 text-sm font-semibold text-danger">
                <Warning size={14} weight="bold" />
                {(view.daysLate === 1 ? td.pastDueOne : td.pastDue)
                  .replace('{date}', calendarDay(view.nextDue))
                  .replace('{days}', String(view.daysLate))}
              </span>
            ) : (
              <span className="text-sm text-text-secondary">{td.nextDue.replace('{date}', calendarDay(view.nextDue))}</span>
            )
          ) : null}
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-background" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
          <div className={`h-full rounded-full ${late ? 'bg-danger' : 'bg-success'}`} style={{ width: `${pct}%` }} />
        </div>
        <div className="mt-2 text-sm text-text-secondary">
          {td.paidOf.replace('{paid}', fmtMoney(view.paid)).replace('{total}', fmtMoney(view.total))}
        </div>
      </section>
    )
  }

  if (view.kind === 'completed') {
    return (
      <section className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-success/40 bg-success/5 p-5">
        <CheckCircle size={22} weight="fill" className="text-success" />
        <span className="text-lg font-bold text-foreground">{td.paidInFull}</span>
        <span className="text-sm text-text-secondary">
          {td.paidInFullLine
            .replace('{total}', fmtMoney(view.total))
            .replace('{date}', view.lastPaymentAt ? shopDate(view.lastPaymentAt, timeZone) : '—')}
        </span>
      </section>
    )
  }

  if (view.kind === 'cancelled') {
    const parts = [
      cancellation && cancellation.refunded > 0 ? td.refunded.replace('{amount}', fmtMoney(cancellation.refunded)) : null,
      cancellation && cancellation.toStoreCredit > 0 ? td.toStoreCredit.replace('{amount}', fmtMoney(cancellation.toStoreCredit)) : null,
      cancellation && cancellation.moved > 0 ? td.moved.replace('{amount}', fmtMoney(cancellation.moved)) : null,
      cancellation ? td.feeKept.replace('{amount}', fmtMoney(cancellation.feeKept)) : null,
    ].filter(Boolean)
    return (
      <section className="rounded-xl border border-border bg-background/60 p-5">
        <div className="text-lg font-bold text-foreground">
          {td.cancelled.replace('{date}', view.at ? shopDate(view.at, timeZone) : '')}
        </div>
        {parts.length ? <div className="mt-1 text-sm text-text-secondary">{parts.join(' · ')}</div> : null}
      </section>
    )
  }

  return (
    <section className="rounded-xl border border-border bg-card p-5">
      <LayawayStatusBadge status={view.status as LayawayStatus} />
    </section>
  )
}

/** A closed-by-default row that opens in place. */
function Fold({ title, summary, children }: { title: string; summary: string | null; children: ReactNode }) {
  return (
    <details className="group">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-5 py-3 text-sm [&::-webkit-details-marker]:hidden">
        <CaretRight size={14} weight="bold" className="text-muted transition-transform group-open:rotate-90" />
        <span className="font-bold text-foreground">{title}</span>
        {summary ? <span className="ml-auto text-text-secondary">{summary}</span> : null}
      </summary>
      <div className="px-5 pb-4">{children}</div>
    </details>
  )
}

function MathRow({ label, value, bold = false }: { label: ReactNode; value: number; bold?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4 py-0.5">
      <span className="min-w-0 text-foreground">{label}</span>
      <span className={`font-mono ${bold ? 'text-base font-bold' : ''} ${value < 0 ? 'text-text-secondary' : 'text-foreground'}`}>
        {value < 0 ? `−${fmtMoney(-value)}` : fmtMoney(value)}
      </span>
    </div>
  )
}

function ItemName({ item, onPhoto }: { item: LayawayDetailItem; onPhoto: () => void }) {
  return (
    <span className="inline-flex items-center gap-2">
      {item.photoUrls.length > 0 ? <ItemPhotoThumb urls={item.photoUrls} onOpen={onPhoto} /> : null}
      {item.inventory_item_id ? (
        <Link href={`/inventory/${item.inventory_item_id}`} className="hover:underline">
          {item.description}
        </Link>
      ) : (
        <span>{item.description}</span>
      )}
    </span>
  )
}

function scheduleLabel(k: LayawayScheduleKind, t: ReturnType<typeof useI18n>['t']): string {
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

function fmtMoney(v: number): string {
  if (!isFinite(v)) return '—'
  return v.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 })
}
