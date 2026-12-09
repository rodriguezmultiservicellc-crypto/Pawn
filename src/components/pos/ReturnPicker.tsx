'use client'

import { useMemo, useState, useTransition } from 'react'
import { X } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { r4 } from '@/lib/pos/cart'
import {
  computeReturnRefund,
  isReturnQtyAllowed,
  type ReturnSaleTotals,
} from '@/lib/pos/returns'
import { useVoidReasonOptional } from '@/lib/voids/context'
import { voidReasonReady } from '@/lib/voids/reason'
import { refundLeft, splitWithCard, type RefundMethod } from '@/lib/pos/refund-lines'

export type ReturnPickerSaleItem = {
  id: string
  description: string
  quantity: number
  unit_price: number
  /** sale_items.line_total — net of the line discount. */
  line_total: number
  /** sale_items.tax_amount: this line's own tax (0095); null on older and flat-rate sales. */
  line_tax: number | null
  returned_qty: number
  has_inventory: boolean
}

export type ReturnLineState = {
  sale_item_id: string
  quantity: string
  restock: boolean
}

// The New sale screen's look (Cart.tsx): the item table on top, one bar
// below — reason · refund · total + the button (Eddy, 2026-12-09).
const FOCUS =
  'focus-visible:outline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-blue'
const LABEL = 'text-xs font-semibold uppercase tracking-[0.08em] text-muted'
const SMALL_INPUT = `h-11 rounded-md border border-border bg-card px-2.5 text-right font-mono text-sm text-foreground outline-none focus:border-blue ${FOCUS}`

export function ReturnPicker({
  saleId,
  sale,
  saleItems,
  onSubmit,
  storeCreditEnabled = false,
  hasCustomer = false,
  preselect = [],
}: {
  saleId: string
  /** The sale's stored totals — the refund is a share of these. */
  sale: ReturnSaleTotals
  saleItems: ReturnPickerSaleItem[]
  /** cardAvailable: Stripe can give back only that much on the card — the
   *  picker splits the rest (patches/0211). */
  onSubmit: (
    formData: FormData,
  ) => Promise<{ error?: string; ok?: boolean; cardAvailable?: number }>
  /** Tenant has store credit switched on (settings.store_credit_enabled). */
  storeCreditEnabled?: boolean
  /** The sale has an identified customer to credit. */
  hasCustomer?: boolean
  /** Lines to start with everything left of them chosen (the layaway page's picks). */
  preselect?: string[]
}) {
  const { t } = useI18n()
  const tr = t.pos.return
  // Same rule as a void (patches/0208): the shop may make the reason optional.
  const reasonOptional = useVoidReasonOptional()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [reason, setReason] = useState<string>('')
  // How the refund goes back: one way, or split (patches/0211). Every way but
  // the last is typed; the last takes what is left.
  const [ways, setWays] = useState<Array<{ method: RefundMethod; amount: string }>>([{ method: 'cash', amount: '' }])
  const [note, setNote] = useState<string | null>(null)
  const [lines, setLines] = useState<Record<string, ReturnLineState>>(() => {
    const init: Record<string, ReturnLineState> = {}
    for (const it of saleItems) {
      init[it.id] = {
        sale_item_id: it.id,
        quantity: preselect.includes(it.id) ? String(Math.max(0, r4(it.quantity - it.returned_qty))) : '0',
        restock: it.has_inventory,
      }
    }
    return init
  })

  // Same function the server action uses, so the number shown here is the
  // number that gets refunded: discounts and tax travel with the goods, and
  // it can never exceed what was paid.
  const totals = useMemo(
    () =>
      computeReturnRefund({
        sale,
        lines: saleItems.map((it) => {
          const q = parseFloat(lines[it.id]?.quantity || '0')
          return {
            sold_quantity: it.quantity,
            already_returned: it.returned_qty,
            line_total: it.line_total,
            line_tax: it.line_tax,
            return_quantity: isFinite(q) && q > 0 ? q : 0,
          }
        }),
      }),
    [sale, saleItems, lines],
  )

  const remainingAny = saleItems.some(
    (it) => r4(it.quantity - it.returned_qty) > 0,
  )
  const reasonOk = voidReasonReady(reason, reasonOptional, 10)

  const methods: RefundMethod[] = ['cash', 'card', 'check', 'other', ...(storeCreditEnabled && hasCustomer ? (['store_credit'] as const) : [])]
  const methodLabel = (m: RefundMethod): string =>
    m === 'cash' ? t.pos.payment.methodCash
    : m === 'card' ? t.pos.payment.methodCard
    : m === 'check' ? t.pos.payment.methodCheck
    : m === 'other' ? t.pos.payment.methodOther
    : t.storeCredit.refundMethod
  const typed = ways.slice(0, -1).map((w) => parseFloat(w.amount))
  const lastAmount = refundLeft(totals.total, typed)
  const wayAmounts = [...typed, lastAmount]
  const waysOk = wayAmounts.every((a) => Number.isFinite(a) && a > 0)
  const usedMethods = new Set(ways.map((w) => w.method))

  function setWay(i: number, patch: Partial<{ method: RefundMethod; amount: string }>) {
    setWays((cur) => cur.map((w, j) => (j === i ? { ...w, ...patch } : w)))
  }
  function addWay() {
    const next = methods.find((m) => !usedMethods.has(m))
    if (!next) return
    // The way being split keeps nothing typed yet; the new one takes the rest.
    setWays((cur) => [...cur.slice(0, -1), { ...cur[cur.length - 1], amount: '' }, { method: next, amount: '' }])
  }
  function removeWay(i: number) {
    setWays((cur) => (cur.length > 1 ? cur.filter((_, j) => j !== i) : cur))
  }

  function update(saleItemId: string, patch: Partial<ReturnLineState>) {
    setLines((cur) => ({
      ...cur,
      [saleItemId]: { ...cur[saleItemId], ...patch },
    }))
  }

  function submit() {
    setError(null)
    const selectedLines: ReturnLineState[] = []
    for (const it of saleItems) {
      const ln = lines[it.id]
      const q = parseFloat(ln?.quantity || '0')
      const remaining = r4(it.quantity - it.returned_qty)
      if (!isFinite(q) || q <= 0) continue
      if (q > remaining + 0.0001) {
        setError(tr.cantExceed)
        return
      }
      if (!isReturnQtyAllowed(q, remaining)) {
        setError(t.pos.errors.returnQtyWhole)
        return
      }
      selectedLines.push({
        sale_item_id: it.id,
        quantity: ln.quantity,
        restock: ln.restock,
      })
    }
    if (selectedLines.length === 0) {
      setError(t.pos.errors.noEligibleItems)
      return
    }
    if (!reasonOk) {
      setError(tr.reasonHelp)
      return
    }
    const fd = new FormData()
    fd.set('sale_id', saleId)
    fd.set('reason', reason)
    fd.set('refund_method', ways[0].method)
    fd.set('refunds', JSON.stringify(ways.map((w, i) => ({ method: w.method, amount: wayAmounts[i] }))))
    fd.set('items_count', String(selectedLines.length))
    selectedLines.forEach((ln, i) => {
      fd.set(`item_${i}_sale_item_id`, ln.sale_item_id)
      fd.set(`item_${i}_quantity`, ln.quantity)
      fd.set(`item_${i}_restock`, ln.restock ? 'on' : '')
    })
    startTransition(async () => {
      const res = await onSubmit(fd)
      if (res.cardAvailable != null) {
        // Stripe can give back only part of it on the card: that much on the
        // card, the rest another way the clerk picks (cash to start).
        const rest = ways.find((w) => w.method !== 'card')?.method
        const split = splitWithCard(totals.total, res.cardAvailable, rest && rest !== 'card' ? rest : 'cash')
        setWays(split.map((l, i) => ({ method: l.method, amount: i < split.length - 1 ? l.amount.toFixed(2) : '' })))
        setNote(tr.cardShortSplit.replace('{amount}', fmtMoney(res.cardAvailable)))
        setError(null)
        return
      }
      if (res.error) setError(res.error)
    })
  }

  if (!remainingAny) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-center text-sm text-muted">
        {tr.noEligibleItems}
      </div>
    )
  }

  // As tall as the window, like New sale (Cart.tsx), so the bar sits at the
  // bottom of the screen; sticky so a long list never pushes it off (Eddy,
  // 2026-12-09).
  return (
    <div className="flex min-h-[calc(100dvh-8rem)] flex-col gap-4">
      {error ? (
        <div className="rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">
          {error}
        </div>
      ) : null}

      {/* ── Items ──────────────────────────────────────────────────────── */}
      <div className="overflow-x-auto rounded-lg border border-border bg-card">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left">
              <th className={`${LABEL} px-4 py-3`}>#</th>
              <th className={`${LABEL} px-4 py-3`}>{t.pos.cart.itemDescription}</th>
              <th className={`${LABEL} px-4 py-3 text-right`}>{tr.colSold}</th>
              <th className={`${LABEL} px-4 py-3 text-right`}>{tr.colReturn}</th>
              <th className={`${LABEL} px-4 py-3 text-right`}>{t.pos.cart.unitPrice}</th>
              <th className={`${LABEL} px-4 py-3 text-right`}>{tr.refundMerchandise}</th>
              <th className={`${LABEL} px-4 py-3 text-center`}>{tr.colRestock}</th>
            </tr>
          </thead>
          <tbody>
            {saleItems.map((it, idx) => {
              const remaining = r4(it.quantity - it.returned_qty)
              const ln = lines[it.id]
              return (
                <tr key={it.id} className="border-b border-border last:border-b-0">
                  <td className="px-4 py-3 font-mono text-muted">{idx + 1}</td>
                  <td className="px-4 py-3 font-semibold text-foreground">{it.description}</td>
                  <td className="px-4 py-3 text-right font-mono text-foreground">
                    {it.quantity}
                    {it.returned_qty > 0 ? (
                      <span className="ml-1 text-xs text-muted">(−{it.returned_qty})</span>
                    ) : null}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <input
                      type="number"
                      step={Number.isInteger(remaining) ? 1 : 'any'}
                      inputMode="numeric"
                      min={0}
                      max={remaining}
                      value={ln?.quantity ?? '0'}
                      onChange={(e) => update(it.id, { quantity: e.target.value })}
                      disabled={remaining <= 0}
                      aria-label={`${tr.colReturn}: ${it.description}`}
                      className={`${SMALL_INPUT} w-20 disabled:opacity-45`}
                    />
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-foreground">{fmtMoney(it.unit_price)}</td>
                  <td className="px-4 py-3 text-right font-mono font-semibold text-foreground">
                    {fmtMoney(totals.lineValues[idx] ?? 0)}
                  </td>
                  <td className="px-4 py-3 text-center">
                    <input
                      type="checkbox"
                      checked={ln?.restock ?? true}
                      onChange={(e) => update(it.id, { restock: e.target.checked })}
                      disabled={!it.has_inventory}
                      aria-label={`${tr.restock}: ${it.description}`}
                      className={`h-5 w-5 rounded border-border disabled:opacity-45 ${FOCUS}`}
                    />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {/* ── Return bar: reason · refund · total ────────────────────────── */}
      <div className="sticky bottom-0 z-10 mt-auto bg-background pb-2 pt-2">
      <div className="grid grid-cols-1 rounded-lg border border-foreground bg-card md:grid-cols-2 xl:grid-cols-[minmax(240px,1fr)_minmax(300px,1.2fr)_minmax(240px,1fr)]">
        {/* a. Reason */}
        <div className="space-y-2 p-4">
          <div className={LABEL}>
            {tr.reason}
            {reasonOptional ? ` ${t.common.reasonOptional}` : ''}
          </div>
          <textarea
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            aria-label={tr.reason}
            className={`block w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground outline-none focus:border-blue ${FOCUS}`}
          />
          {reasonOptional ? null : <p className="text-xs text-muted">{tr.reasonHelp}</p>}
        </div>

        {/* b. What goes back, and how */}
        <div className="space-y-1 border-t border-border p-4 md:border-l md:border-t-0">
          <Row label={tr.refundMerchandise} value={fmtMoney(totals.merchandise)} />
          {totals.discount > 0 ? <Row label={tr.refundDiscount} value={`−${fmtMoney(totals.discount)}`} /> : null}
          <Row label={tr.refundTax} value={fmtMoney(totals.tax)} />
          {note ? <p className="rounded-md border border-warning/40 bg-warning/10 px-2.5 py-1.5 text-xs text-foreground">{note}</p> : null}
          <div className="pt-1 text-sm font-semibold text-muted">{tr.refundMethod}</div>
          {ways.map((w, i) => {
            const last = i === ways.length - 1
            return (
              <div key={i} className="flex min-h-11 items-center gap-2 text-sm">
                <span className="flex w-full min-w-0 items-center gap-2">
                  {/* Store credit only with an identified customer — there is
                      no account to credit on an anonymous walk-in sale. */}
                  <select
                    value={w.method}
                    onChange={(e) => setWay(i, { method: e.target.value as RefundMethod })}
                    aria-label={tr.refundMethod}
                    className={`h-11 min-w-0 flex-1 rounded-md border border-border bg-card px-2.5 text-sm text-foreground outline-none focus:border-blue ${FOCUS}`}
                  >
                    {methods
                      .filter((m) => m === w.method || !usedMethods.has(m))
                      .map((m) => (
                        <option key={m} value={m}>{methodLabel(m)}</option>
                      ))}
                  </select>
                  {ways.length > 1 ? (
                    last ? (
                      <span className={`w-24 text-right font-mono font-semibold ${lastAmount > 0 ? 'text-foreground' : 'text-danger'}`}>
                        {fmtMoney(lastAmount)}
                      </span>
                    ) : (
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        inputMode="decimal"
                        value={w.amount}
                        onChange={(e) => setWay(i, { amount: e.target.value })}
                        aria-label={`${tr.refundMethod}: ${methodLabel(w.method)}`}
                        className={`${SMALL_INPUT} w-24`}
                      />
                    )
                  ) : null}
                  {ways.length > 1 ? (
                    <button
                      type="button"
                      onClick={() => removeWay(i)}
                      aria-label={tr.splitRemove}
                      title={tr.splitRemove}
                      className={`grid h-11 w-9 shrink-0 place-items-center rounded-md text-muted hover:bg-danger/10 hover:text-danger ${FOCUS}`}
                    >
                      <X size={14} weight="bold" />
                    </button>
                  ) : null}
                </span>
              </div>
            )
          })}
          {ways.length < methods.length ? (
            <button
              type="button"
              onClick={addWay}
              className={`inline-flex h-11 items-center text-sm font-semibold text-blue hover:text-blue-2 hover:underline ${FOCUS}`}
            >
              {tr.splitAdd}
            </button>
          ) : null}
          {usedMethods.has('store_credit') ? <p className="text-xs text-muted">{t.storeCredit.refundMethodHelp}</p> : null}
          {usedMethods.has('card') ? <p className="text-xs text-muted">{tr.cardRefundHelp}</p> : null}
          {usedMethods.has('other') ? <p className="text-xs text-muted">{tr.otherHelp}</p> : null}
          {totals.capped ? <p className="text-xs text-warning">{tr.refundCapped}</p> : null}
        </div>

        {/* c. Total + the button */}
        <div className="space-y-2 border-t border-border p-4 md:col-span-2 xl:col-span-1 xl:border-l xl:border-t-0">
          <div className={LABEL}>{tr.refundDue}</div>
          <div className="font-mono text-[40px] font-bold leading-none tabular-nums text-foreground">
            {fmtMoney(totals.total)}
          </div>
          <button
            type="button"
            disabled={pending || totals.total <= 0 || !reasonOk || !waysOk}
            onClick={submit}
            className={`flex h-14 w-full items-center justify-center rounded-md bg-gold text-[17px] font-bold text-navy transition-colors hover:bg-gold-2 disabled:cursor-not-allowed disabled:opacity-45 ${FOCUS}`}
          >
            {pending ? tr.submitting : tr.submitAmount.replace('{amount}', fmtMoney(totals.total))}
          </button>
        </div>
      </div>
      </div>
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-h-11 items-center justify-between text-sm">
      <span className="font-semibold text-muted">{label}</span>
      <span className="shrink-0 whitespace-nowrap font-mono font-semibold text-foreground">{value}</span>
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
