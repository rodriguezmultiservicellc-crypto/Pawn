'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useVoidReasonOptional } from '@/lib/voids/context'
import { voidReasonReady } from '@/lib/voids/reason'
import { Footer, Modal } from '@/components/pawn/RecordPaymentDialog'
import { voidReceiptAction } from '../actions'
import Link from 'next/link'
import { ArrowLeft } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import {
  ChangeTermsDialog,
  InvoiceStatusBadge,
  PaymentsTable,
  VendorPaymentDialog,
  useTermsText,
} from '@/components/inventory/Payables'
import { invoiceBalance, type InvoiceView, type PaymentView, owesNothing } from '@/lib/inventory/payables'
import { formatMoney } from '@/lib/format/money'
import PrintTagsMenu from '@/components/labels/PrintTagsMenu'
import { inventoryCategoryOptions, inventoryMetalOptions, inventoryStatusLabel } from '@/components/inventory/options'
import type { TemplateChoice } from '@/lib/labels/templates'
import type { ReceiptPricing } from '@/lib/inventory/receiving'

/** /api/print/tags prints at most this many items per run. */
const TAGS_PER_PRINT = 200

export type ReceiptGroupView = {
  id: string
  pricing: ReceiptPricing
  rate: number
  group_grams: number | null
  line_cost: number
  item_count: number
  label: string | null
  items: Array<{
    id: string
    sku: string
    description: string
    category: string
    metal: string | null
    karat: string | null
    weight_grams: number | null
    cost: number
    list_price: number | null
    status: string
  }>
}

export default function ReceiptView({
  receipt,
  groups,
  tagChoices,
  justReceived,
  invoice,
  vendorInvoices,
  payments,
  today,
  memo = null,
  repairBill = null,
}: {
  receipt: {
    receipt_number: string
    invoice_number: string | null
    received_on: string
    notes: string | null
    total_cost: number
    item_count: number
    vendor: string
    received_by: string | null
  }
  groups: ReceiptGroupView[]
  tagChoices: TemplateChoice[]
  justReceived: boolean
  invoice: InvoiceView
  /** The vendor's invoices, so one payment can pay several. */
  vendorInvoices: InvoiceView[]
  payments: PaymentView[]
  today: string
  /** A memo bill (patches/0325): the memo piece it is for; null = a delivery. */
  memo?: { endKind: string | null; itemId: string; sku: string | null; description: string | null; saleId: string | null } | null
  /** A workshop bill (patches/0331): the send-out and its repair ticket. */
  repairBill?: { number: string; ticketId: string; ticketNumber: string } | null
}) {
  const { t } = useI18n()
  const tr = t.inventory.receiving
  const tp = tr.pay
  const termsText = useTermsText()
  const [dialog, setDialog] = useState<'pay' | 'terms' | null>(null)
  const voided = invoice.voided_at != null
  const balance = invoiceBalance(invoice.total, invoice.paid, owesNothing(invoice))
  const categories = inventoryCategoryOptions(t.inventory)
  const metals = inventoryMetalOptions(t.inventory)
  const ids = groups.flatMap((g) => g.items.map((i) => i.id))
  const batches: string[][] = []
  for (let i = 0; i < ids.length; i += TAGS_PER_PRINT) batches.push(ids.slice(i, i + TAGS_PER_PRINT))

  const summary = (g: ReceiptGroupView) =>
    g.pricing === 'piece'
      ? tr.groupSummary.piece.replace('{n}', String(g.item_count)).replace('{rate}', formatMoney(g.rate))
      : g.pricing === 'gram'
        ? tr.groupSummary.gram.replace('{rate}', formatMoney(g.rate))
        : tr.groupSummary.group_gram
            .replace('{grams}', String(g.group_grams))
            .replace('{rate}', formatMoney(g.rate))
            .replace('{cost}', formatMoney(g.line_cost))

  const printButtons = batches.map((b, i) => (
    <PrintTagsMenu
      key={i}
      kind="inventory"
      target={{ ids: b.join(',') }}
      choices={tagChoices}
      label={
        batches.length === 1
          ? t.tags.print
          : tr.printRange
              .replace('{from}', String(i * TAGS_PER_PRINT + 1))
              .replace('{to}', String(i * TAGS_PER_PRINT + b.length))
      }
    />
  ))

  return (
    <div className="space-y-5">
      <Link href="/inventory/receiving" className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
        <ArrowLeft size={14} weight="bold" />
        {tr.backToList}
      </Link>

      {justReceived && ids.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-success/30 bg-success/5 px-4 py-3">
          <span className="text-sm text-foreground">{tr.justReceived}</span>
          <div className="flex flex-wrap items-center gap-2">{printButtons}</div>
        </div>
      ) : null}

      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-foreground">
            <span className="font-mono">{receipt.receipt_number}</span> · {receipt.vendor}
          </h1>
          {receipt.notes ? <p className="mt-1 max-w-3xl text-sm text-text-secondary">{receipt.notes}</p> : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!justReceived && !voided && ids.length > 0 ? printButtons : null}
          {/* Void (patches/0220): only while nothing is paid on it. */}
          {!voided && invoice.paid === 0 && !memo ? <VoidReceiptButton receiptId={invoice.id} receiptNumber={receipt.receipt_number} /> : null}
        </div>
      </header>

      {voided ? (
        <div className="rounded-xl border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-foreground">
          <span className="font-semibold text-danger">{tr.voidReceipt.banner}</span> {invoice.void_reason}
          <span className="block text-text-secondary">{memo ? t.memo.billUndone : tr.voidReceipt.bannerHelp}</span>
        </div>
      ) : null}

      {invoice.on_memo && !voided ? (
        <div className="rounded-xl border border-warning/30 bg-warning/5 px-4 py-3 text-sm text-foreground">
          <span className="font-semibold">{t.memo.receiptBanner}</span>{' '}
          <Link href={`/inventory/memo?vendor=${invoice.vendor_id}`} className="font-semibold text-blue hover:underline">
            {t.memo.pastDueLink}
          </Link>
        </div>
      ) : null}

      {memo ? (
        <div className="rounded-xl border border-border bg-card px-4 py-3 text-sm">
          <div className={LABEL}>{t.memo.billPiece}</div>
          <p className="mt-1 text-foreground">
            <Link href={`/inventory/${memo.itemId}`} className="font-mono font-bold text-blue hover:underline">
              {memo.sku ?? '—'}
            </Link>{' '}
            {memo.description ?? ''}
          </p>
          <p className="mt-1 text-text-secondary">
            {memo.endKind === 'bought' ? t.memo.billBought : t.memo.billSold}{' '}
            {memo.saleId ? (
              <Link href={`/pos/sales/${memo.saleId}`} className="font-semibold text-blue hover:underline">
                {t.memo.billSaleLink}
              </Link>
            ) : null}
          </p>
        </div>
      ) : null}

      {repairBill ? (
        <div className="rounded-xl border border-border bg-card px-4 py-3 text-sm">
          <div className={LABEL}>{t.sendout.billFor}</div>
          <p className="mt-1 text-foreground">
            <span className="font-mono font-bold">{repairBill.number}</span> ·{' '}
            <Link href={`/repair/${repairBill.ticketId}`} className="font-mono font-bold text-blue hover:underline">
              {repairBill.ticketNumber}
            </Link>
          </p>
        </div>
      ) : null}

      <dl className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-card p-4 text-sm sm:grid-cols-5">
        <div>
          <dt className={LABEL}>{tr.colInvoice}</dt>
          <dd className="text-foreground">{receipt.invoice_number ?? '—'}</dd>
        </div>
        <div>
          <dt className={LABEL}>{tr.receivedOn}</dt>
          <dd className="text-foreground">{receipt.received_on}</dd>
        </div>
        <div>
          <dt className={LABEL}>{tr.receivedBy}</dt>
          <dd className="text-foreground">{receipt.received_by ?? '—'}</dd>
        </div>
        <div>
          <dt className={LABEL}>{tr.totalItems}</dt>
          <dd className="font-mono text-foreground">{receipt.item_count}</dd>
        </div>
        <div>
          <dt className={LABEL}>{tr.totalCost}</dt>
          <dd className="font-mono text-lg font-bold text-foreground">{formatMoney(receipt.total_cost)}</dd>
        </div>
      </dl>

      {/* ── Payment (patches/0141) ─────────────────────────────────────── */}
      <section className="rounded-xl border border-border bg-card">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-base font-bold text-foreground">{tp.title}</h2>
            <InvoiceStatusBadge invoice={invoice} today={today} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!voided && !invoice.on_memo ? (
              <button type="button" onClick={() => setDialog('terms')} className={`${OUTLINE_BTN} h-9 px-3`}>
                {tp.changeTerms}
              </button>
            ) : null}
            {balance > 0 ? (
              <button type="button" onClick={() => setDialog('pay')} className={`${PRIMARY_BTN} h-9 px-3`}>
                {tp.recordPayment}
              </button>
            ) : null}
          </div>
        </header>
        <dl className="grid grid-cols-2 gap-3 px-4 py-3 text-sm sm:grid-cols-4">
          <div>
            <dt className={LABEL}>{tp.terms}</dt>
            <dd className="text-foreground">{termsText(invoice.terms, invoice.net_days)}</dd>
          </div>
          <div>
            <dt className={LABEL}>{tp.colDue}</dt>
            <dd className={balance > 0 && invoice.due_on < today ? 'font-semibold text-danger' : 'text-foreground'}>
              {invoice.due_on}
            </dd>
          </div>
          <div>
            <dt className={LABEL}>{tp.colPaid}</dt>
            <dd className="font-mono text-foreground">{formatMoney(invoice.paid)}</dd>
          </div>
          <div>
            <dt className={LABEL}>{tp.colBalance}</dt>
            <dd className="font-mono text-lg font-bold text-foreground">{formatMoney(balance)}</dd>
          </div>
        </dl>
        <div className="border-t border-border">
          <h3 className={`${LABEL} px-4 pt-3`}>{tp.payments}</h3>
          <PaymentsTable payments={payments} receiptId={invoice.id} />
        </div>
      </section>
      {dialog === 'pay' ? (
        <VendorPaymentDialog
          vendor={{ id: invoice.vendor_id, name: invoice.vendor }}
          invoices={vendorInvoices}
          focusReceiptId={invoice.id}
          today={today}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog === 'terms' ? <ChangeTermsDialog invoice={invoice} onClose={() => setDialog(null)} /> : null}

      {groups.map((g, gi) => (
        <section key={g.id} className="rounded-xl border border-border bg-card">
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
            <h2 className="text-base font-bold text-foreground">
              {tr.groupNumber.replace('{n}', String(gi + 1))} · {tr.pricing[g.pricing]}
              {g.label ? <span className="font-normal text-text-secondary"> · {g.label}</span> : null}
            </h2>
            <span className="font-mono text-sm text-foreground">
              {summary(g)} · {(g.item_count === 1 ? tr.groupTotalOne : tr.groupTotal.replace('{n}', String(g.item_count))).replace('{cost}', formatMoney(g.line_cost))}
            </span>
          </header>
          <div className="overflow-x-auto px-4 py-2">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="text-left">
                  <th className={`${LABEL} pb-1`}>{tr.colSku}</th>
                  <th className={`${LABEL} pb-1`}>{tr.description}</th>
                  <th className={`${LABEL} pb-1`}>{tr.category}</th>
                  <th className={`${LABEL} pb-1`}>{tr.metal}</th>
                  <th className={`${LABEL} pb-1 text-right`}>{tr.weight}</th>
                  <th className={`${LABEL} pb-1 text-right`}>{tr.cost}</th>
                  <th className={`${LABEL} pb-1 text-right`}>{tr.listPrice}</th>
                  <th className={`${LABEL} pb-1 pl-4`}>{tr.colStatus}</th>
                </tr>
              </thead>
              <tbody>
                {g.items.map((i) => (
                  <tr key={i.id} className="border-t border-border">
                    <td className="py-1.5">
                      <Link href={`/inventory/${i.id}`} className="font-mono font-bold text-blue hover:underline">
                        {i.sku}
                      </Link>
                    </td>
                    <td className="py-1.5 text-foreground">{i.description}</td>
                    <td className="py-1.5">{categories.find((c) => c.value === i.category)?.label ?? i.category}</td>
                    <td className="py-1.5">
                      {[metals.find((m) => m.value === i.metal && m.value !== '')?.label, i.karat].filter(Boolean).join(' ') || '—'}
                    </td>
                    <td className="py-1.5 text-right font-mono">{i.weight_grams ?? '—'}</td>
                    <td className="py-1.5 text-right font-mono font-semibold">{formatMoney(i.cost)}</td>
                    <td className="py-1.5 text-right font-mono">{formatMoney(i.list_price)}</td>
                    <td className="py-1.5 pl-4">{inventoryStatusLabel(t.inventory, i.status)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  )
}

/** Void this receipt (patches/0220): asks for a reason (optional when the
 *  shop allows it, rule 59); the database refuses one with a payment or a
 *  piece that is no longer in stock. */
function VoidReceiptButton({ receiptId, receiptNumber }: { receiptId: string; receiptNumber: string }) {
  const { t } = useI18n()
  const tv = t.inventory.receiving.voidReceipt
  const router = useRouter()
  const reasonOptional = useVoidReasonOptional()
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true)
          setReason('')
          setError(null)
        }}
        className={`${OUTLINE_BTN} h-11 text-danger`}
      >
        {tv.button}
      </button>
      {open ? (
        <Modal title={tv.title.replace('{number}', receiptNumber)} onClose={() => setOpen(false)}>
          <p className="mb-3 text-sm text-text-secondary">{tv.help}</p>
          <label className="block">
            <span className={`block ${LABEL}`}>
              {tv.reason}
              {reasonOptional ? ` ${t.common.reasonOptional}` : ''}
            </span>
            <input autoFocus value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} className={`${INPUT} mt-1`} />
          </label>
          {error ? <p className="mt-3 text-sm text-danger">{error}</p> : null}
          <Footer>
            <button type="button" onClick={() => setOpen(false)} className={OUTLINE_BTN}>
              {tv.cancel}
            </button>
            <button
              type="button"
              disabled={pending || !voidReasonReady(reason, reasonOptional, 1)}
              onClick={() =>
                start(async () => {
                  const r = await voidReceiptAction(receiptId, reason)
                  if (!r.ok) {
                    setError(r.error === 'moved' ? tv.errors.moved.replace('{n}', String(r.count ?? 0)) : tv.errors[r.error])
                    return
                  }
                  setOpen(false)
                  router.refresh()
                })
              }
              className={`${PRIMARY_BTN} h-11`}
            >
              {tv.confirm}
            </button>
          </Footer>
        </Modal>
      ) : null}
    </>
  )
}
