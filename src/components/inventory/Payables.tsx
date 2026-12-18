'use client'

import { useMemo, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useI18n } from '@/lib/i18n/context'
import { useVoidReasonOptional } from '@/lib/voids/context'
import { FOCUS, INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import { formatMoney } from '@/lib/format/money'
import { Footer, Modal } from '@/components/pawn/RecordPaymentDialog'
import {
  allocateOldestFirst,
  invoiceBalance,
  invoiceStatus,
  NET_DAY_CHOICES,
  PAYMENT_METHODS,
  type InvoiceStatus,
  type InvoiceView,
  type PaymentView,
  type ReceiptTerms,
  type VendorPaymentMethod,
  owesNothing,
} from '@/lib/inventory/payables'
import {
  recordVendorPaymentAction,
  setReceiptTermsAction,
  voidVendorPaymentAction,
  type PaymentError,
} from '@/app/(staff)/inventory/receiving/actions'

/** Field labels: block, so boxes in a row line up. */
const LBL = `block ${LABEL}`

// ── Terms ────────────────────────────────────────────────────────────────────

/** 'paid' (paid now — receiving only), 'due', a net-days choice, or 'other'. */
export type TermChoice = 'paid' | 'due' | `${(typeof NET_DAY_CHOICES)[number]}` | 'other'

export type TermsValue = { choice: TermChoice; otherDays: string }

/** The terms a choice means; null when 'other' days are not a valid number. */
export function termsOf(v: TermsValue): { terms: ReceiptTerms; netDays: number | null } | null {
  if (v.choice === 'paid' || v.choice === 'due') return { terms: 'due_on_receipt', netDays: null }
  const days = v.choice === 'other' ? Number(v.otherDays) : Number(v.choice)
  return Number.isInteger(days) && days >= 1 && days <= 365 ? { terms: 'net', netDays: days } : null
}

export function termsChoiceFor(terms: ReceiptTerms, netDays: number | null): TermsValue {
  if (terms !== 'net' || netDays == null) return { choice: 'due', otherDays: '' }
  const preset = NET_DAY_CHOICES.find((d) => d === netDays)
  return preset ? { choice: `${preset}` as TermChoice, otherDays: '' } : { choice: 'other', otherDays: String(netDays) }
}

export function TermsPicker({
  value,
  onChange,
  allowPaidNow,
}: {
  value: TermsValue
  onChange: (v: TermsValue) => void
  allowPaidNow: boolean
}) {
  const { t } = useI18n()
  const tp = t.inventory.receiving.pay
  const choices: Array<{ value: TermChoice; label: string }> = [
    ...(allowPaidNow ? [{ value: 'paid' as const, label: tp.termOptions.paidNow }] : []),
    { value: 'due', label: tp.termOptions.due },
    ...NET_DAY_CHOICES.map((d) => ({ value: `${d}` as TermChoice, label: tp.termOptions.net.replace('{n}', String(d)) })),
    { value: 'other', label: tp.termOptions.netOther },
  ]
  return (
    <div className="flex flex-wrap items-end gap-3">
      <label className="block min-w-56">
        <span className={LBL}>{tp.terms}</span>
        <select
          value={value.choice}
          onChange={(e) => onChange({ ...value, choice: e.target.value as TermChoice })}
          className={`${INPUT} mt-1`}
        >
          {choices.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      {value.choice === 'other' ? (
        <label className="block w-28">
          <span className={LBL}>{tp.netDays}</span>
          <input
            inputMode="numeric"
            value={value.otherDays}
            onChange={(e) => onChange({ ...value, otherDays: e.target.value })}
            className={`${INPUT} mt-1 text-right font-mono`}
          />
        </label>
      ) : null}
    </div>
  )
}

/** "Net 30 days" / "Due on receipt". */
export function useTermsText() {
  const { t } = useI18n()
  const tp = t.inventory.receiving.pay
  return (terms: ReceiptTerms, netDays: number | null) =>
    terms === 'net' ? tp.termsText.net.replace('{n}', String(netDays ?? '')) : tp.termsText.due_on_receipt
}

export function ChangeTermsDialog({ invoice, onClose }: { invoice: InvoiceView; onClose: () => void }) {
  const { t } = useI18n()
  const tp = t.inventory.receiving.pay
  const router = useRouter()
  const [value, setValue] = useState<TermsValue>(termsChoiceFor(invoice.terms, invoice.net_days))
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const parsed = termsOf(value)
  return (
    <Modal title={tp.changeTerms} onClose={onClose}>
      <TermsPicker value={value} onChange={setValue} allowPaidNow={false} />
      {error ? <p className="mt-3 text-sm text-danger">{error}</p> : null}
      <Footer>
        <button type="button" onClick={onClose} className={OUTLINE_BTN}>
          {tp.cancel}
        </button>
        <button
          type="button"
          disabled={pending || !parsed}
          onClick={() =>
            start(async () => {
              if (!parsed) return
              const r = await setReceiptTermsAction(invoice.id, parsed.terms, parsed.netDays)
              if (!r.ok) return setError(tp.termsFailed)
              onClose()
              router.refresh()
            })
          }
          className={`${PRIMARY_BTN} h-11`}
        >
          {tp.saveTerms}
        </button>
      </Footer>
    </Modal>
  )
}

// ── Status ───────────────────────────────────────────────────────────────────

const STATUS_CLASS: Record<InvoiceStatus, string> = {
  paid: 'bg-success/15 text-foreground',
  open: 'bg-info/15 text-foreground',
  partial: 'bg-warning/15 text-foreground',
  overdue: 'bg-danger/15 text-danger',
  voided: 'bg-muted/15 text-text-secondary line-through',
  memo: 'bg-warning/15 text-foreground',
}

export function InvoiceStatusBadge({ invoice, today }: { invoice: InvoiceView; today: string }) {
  const { t } = useI18n()
  const s = invoiceStatus({ total: invoice.total, paid: invoice.paid, dueOn: invoice.due_on, voided: invoice.voided_at != null, memo: invoice.on_memo }, today)
  return (
    <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_CLASS[s]}`}>
      {t.inventory.receiving.pay.statuses[s]}
    </span>
  )
}

// ── Record a payment ─────────────────────────────────────────────────────────

/**
 * Pay a vendor: amount, date, method (cash asks whether it came out of the
 * register drawer — Eddy, 2026-11-29), and how much goes on each open
 * invoice. Starts with the oldest due first; every amount can be changed.
 */
export function VendorPaymentDialog({
  vendor,
  invoices,
  focusReceiptId,
  today,
  onClose,
}: {
  vendor: { id: string; name: string }
  /** That vendor's invoices (those with nothing left are left out). */
  invoices: InvoiceView[]
  /** Opened from one invoice: start with only that one paid in full. */
  focusReceiptId?: string
  today: string
  onClose: () => void
}) {
  const { t } = useI18n()
  const tp = t.inventory.receiving.pay
  const router = useRouter()
  // Oldest due first (then oldest received), the order a payment fills them.
  const open = useMemo(
    () =>
      invoices
        .filter((i) => invoiceBalance(i.total, i.paid, owesNothing(i)) > 0)
        .sort((a, b) =>
          a.due_on === b.due_on ? a.received_on.localeCompare(b.received_on) : a.due_on.localeCompare(b.due_on),
        ),
    [invoices],
  )
  const startWith = (): Record<string, string> => {
    const only = open.find((i) => i.id === focusReceiptId)
    if (only) return { [only.id]: invoiceBalance(only.total, only.paid, owesNothing(only)).toFixed(2) }
    return {}
  }
  const [apply, setApply] = useState<Record<string, string>>(startWith)
  const [amount, setAmount] = useState(() => {
    const only = open.find((i) => i.id === focusReceiptId)
    return only ? invoiceBalance(only.total, only.paid, owesNothing(only)).toFixed(2) : ''
  })
  const [paidOn, setPaidOn] = useState(today)
  const [method, setMethod] = useState<VendorPaymentMethod>('check')
  const [reference, setReference] = useState('')
  const [fromDrawer, setFromDrawer] = useState(false)
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const amountNum = Number(amount.replace(/[$,\s]/g, ''))
  const applied = open.reduce((s, i) => s + Math.round((Number(apply[i.id] || 0) || 0) * 100), 0) / 100
  const unapplied = Math.round((amountNum - applied) * 100) / 100

  function applyOldest() {
    const { allocations } = allocateOldestFirst(
      amountNum,
      open.map((i) => ({ id: i.id, balance: invoiceBalance(i.total, i.paid, owesNothing(i)) })),
    )
    setApply(Object.fromEntries(allocations.map((a) => [a.receiptId, a.amount.toFixed(2)])))
  }

  const errText = (e: PaymentError) => tp.errors[e]

  function save() {
    setError(null)
    const allocations = open
      .map((i) => ({ receiptId: i.id, amount: Number(apply[i.id] || 0) }))
      .filter((a) => Number.isFinite(a.amount) && a.amount > 0)
    start(async () => {
      const r = await recordVendorPaymentAction({
        vendorId: vendor.id,
        paidOn,
        amount: amountNum,
        method,
        reference,
        fromDrawer: method === 'cash' && fromDrawer,
        notes,
        allocations,
      })
      if (!r.ok) return setError(errText(r.error))
      onClose()
      router.refresh()
    })
  }

  return (
    <Modal title={tp.payTitle.replace('{vendor}', vendor.name)} onClose={onClose} wide>
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="block">
            <span className={LBL}>{tp.amount}</span>
            <input
              inputMode="decimal"
              value={amount}
              autoFocus
              onChange={(e) => setAmount(e.target.value)}
              onBlur={() => {
                if (Object.keys(apply).length === 0 && amountNum > 0) applyOldest()
              }}
              className={`${INPUT} mt-1 text-right font-mono`}
              placeholder="0.00"
            />
          </label>
          <label className="block">
            <span className={LBL}>{tp.paidOn}</span>
            <input type="date" max={today} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} className={`${INPUT} mt-1`} />
          </label>
          <label className="block">
            <span className={LBL}>{tp.method}</span>
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value as VendorPaymentMethod)}
              className={`${INPUT} mt-1`}
            >
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {tp.methods[m]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block">
            <span className={LBL}>{tp.reference}</span>
            <input value={reference} maxLength={80} onChange={(e) => setReference(e.target.value)} className={`${INPUT} mt-1`} />
          </label>
          <label className="block">
            <span className={LBL}>{tp.notes}</span>
            <input value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} className={`${INPUT} mt-1`} />
          </label>
        </div>
        {method === 'cash' ? <DrawerCheckbox checked={fromDrawer} onChange={setFromDrawer} /> : null}

        <div>
          <div className="mb-1 flex items-center justify-between gap-3">
            <h4 className="text-sm font-bold text-foreground">{tp.applyTitle}</h4>
            <button
              type="button"
              disabled={!(amountNum > 0)}
              onClick={applyOldest}
              className="text-sm font-semibold text-blue hover:underline disabled:opacity-40"
            >
              {tp.applyOldest}
            </button>
          </div>
          <div className="overflow-x-auto rounded-md border border-border">
            <table className="w-full min-w-[560px] text-sm">
              <thead className="bg-background">
                <tr className="text-left">
                  <th className={`${LABEL} px-3 py-1.5`}>{tp.colInvoice}</th>
                  <th className={`${LABEL} px-3 py-1.5`}>{tp.colDue}</th>
                  <th className={`${LABEL} px-3 py-1.5 text-right`}>{tp.colBalance}</th>
                  <th className={`${LABEL} w-36 px-3 py-1.5 text-right`}>{tp.colPay}</th>
                </tr>
              </thead>
              <tbody>
                {open.map((i) => (
                  <tr key={i.id} className="border-t border-border">
                    <td className="px-3 py-1.5">
                      <span className="font-mono font-bold">{i.receipt_number}</span>
                      {i.invoice_number ? <span className="ml-2 text-text-secondary">#{i.invoice_number}</span> : null}
                    </td>
                    <td className={`px-3 py-1.5 ${i.due_on < today ? 'font-semibold text-danger' : ''}`}>{i.due_on}</td>
                    <td className="px-3 py-1.5 text-right font-mono">{formatMoney(invoiceBalance(i.total, i.paid, owesNothing(i)))}</td>
                    <td className="px-3 py-1">
                      <input
                        inputMode="decimal"
                        aria-label={`${tp.colPay} ${i.receipt_number}`}
                        value={apply[i.id] ?? ''}
                        onChange={(e) => setApply((a) => ({ ...a, [i.id]: e.target.value }))}
                        className={`${INPUT} text-right font-mono`}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {amountNum > 0 && unapplied !== 0 ? (
            <p className="mt-2 text-sm text-warning">{tp.unapplied.replace('{amount}', formatMoney(unapplied))}</p>
          ) : null}
        </div>

        {error ? <p className="text-sm text-danger">{error}</p> : null}
        <Footer>
          <button type="button" onClick={onClose} className={OUTLINE_BTN}>
            {tp.cancel}
          </button>
          <button
            type="button"
            disabled={pending || !(amountNum > 0) || unapplied !== 0}
            onClick={save}
            className={`${PRIMARY_BTN} h-11`}
          >
            {pending ? tp.saving : tp.save}
          </button>
        </Footer>
      </div>
    </Modal>
  )
}

export function DrawerCheckbox({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  const { t } = useI18n()
  const tp = t.inventory.receiving.pay
  return (
    <label className="flex items-start gap-3 rounded-md border border-border bg-background px-3 py-2">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className={`mt-1 h-5 w-5 accent-navy ${FOCUS}`}
      />
      <span>
        <span className="block text-sm font-semibold text-foreground">{tp.fromDrawer}</span>
        <span className="block text-xs text-text-secondary">{tp.fromDrawerHelp}</span>
      </span>
    </label>
  )
}

// ── Payments made ────────────────────────────────────────────────────────────

/** Payments with what each put on which invoice; Void asks for a reason. */
export function PaymentsTable({ payments, receiptId }: { payments: PaymentView[]; receiptId?: string }) {
  const { t } = useI18n()
  const tp = t.inventory.receiving.pay
  const router = useRouter()
  const [voiding, setVoiding] = useState<PaymentView | null>(null)
  const [reason, setReason] = useState('')
  const reasonOptional = useVoidReasonOptional()
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  if (payments.length === 0) return <p className="px-4 py-3 text-sm text-text-secondary">{tp.noPayments}</p>
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="text-left">
              <th className={`${LABEL} px-4 py-1.5`}>{tp.colNumber}</th>
              <th className={`${LABEL} px-4 py-1.5`}>{tp.colDate}</th>
              <th className={`${LABEL} px-4 py-1.5`}>{tp.colMethod}</th>
              <th className={`${LABEL} px-4 py-1.5`}>{tp.colReference}</th>
              <th className={`${LABEL} px-4 py-1.5`}>{tp.colInvoice}</th>
              <th className={`${LABEL} px-4 py-1.5 text-right`}>{receiptId ? tp.colApplied : tp.colAmount}</th>
              <th className="px-4 py-1.5" />
            </tr>
          </thead>
          <tbody>
            {payments.map((p) => {
              const here = receiptId ? p.allocations.find((a) => a.receipt_id === receiptId)?.amount ?? 0 : p.amount
              return (
                <tr key={p.id} className={`border-t border-border align-top ${p.voided_at ? 'text-muted' : ''}`}>
                  <td className="px-4 py-2 font-mono">
                    <span className={p.voided_at ? 'line-through' : ''}>{p.payment_number}</span>
                    {p.voided_at ? (
                      <span className="block font-sans text-xs text-danger">
                        {tp.voided}: {p.void_reason}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-4 py-2">{p.paid_on}</td>
                  <td className="px-4 py-2">
                    {tp.methods[p.method]}
                    {p.from_drawer ? (
                      <span className="ml-2 rounded bg-background px-1.5 py-0.5 text-xs text-text-secondary">{tp.drawerTag}</span>
                    ) : null}
                  </td>
                  <td className="px-4 py-2">{p.reference ?? '—'}</td>
                  <td className="px-4 py-2">
                    {p.allocations.map((a) => (
                      <Link
                        key={a.receipt_id}
                        href={`/inventory/receiving/${a.receipt_id}`}
                        className="mr-2 font-mono text-blue hover:underline"
                      >
                        {a.receipt_number}
                        {p.allocations.length > 1 ? ` (${formatMoney(a.amount)})` : ''}
                      </Link>
                    ))}
                  </td>
                  <td className={`px-4 py-2 text-right font-mono ${p.voided_at ? 'line-through' : ''}`}>{formatMoney(here)}</td>
                  <td className="px-4 py-2 text-right">
                    {!p.voided_at ? (
                      <button
                        type="button"
                        onClick={() => {
                          setVoiding(p)
                          setReason('')
                          setError(null)
                        }}
                        className={`${OUTLINE_BTN} h-9 px-3`}
                      >
                        {tp.voidPayment}
                      </button>
                    ) : null}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {voiding ? (
        <Modal title={tp.voidTitle.replace('{number}', voiding.payment_number)} onClose={() => setVoiding(null)}>
          <p className="mb-3 text-sm text-text-secondary">{tp.voidHelp}</p>
          <label className="block">
            <span className={LBL}>{tp.voidReason}{reasonOptional ? ` ${t.common.reasonOptional}` : ''}</span>
            <input autoFocus value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} className={`${INPUT} mt-1`} />
          </label>
          {error ? <p className="mt-3 text-sm text-danger">{error}</p> : null}
          <Footer>
            <button type="button" onClick={() => setVoiding(null)} className={OUTLINE_BTN}>
              {tp.cancel}
            </button>
            <button
              type="button"
              disabled={pending || (!reasonOptional && reason.trim() === '')}
              onClick={() =>
                start(async () => {
                  const r = await voidVendorPaymentAction(voiding.id, reason)
                  if (!r.ok) return setError(tp.voidFailed)
                  setVoiding(null)
                  router.refresh()
                })
              }
              className={`${PRIMARY_BTN} h-11`}
            >
              {tp.voidConfirm}
            </button>
          </Footer>
        </Modal>
      ) : null}
    </>
  )
}
