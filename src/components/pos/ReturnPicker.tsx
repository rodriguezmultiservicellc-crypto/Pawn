'use client'

import { useMemo, useState, useTransition } from 'react'
import { ArrowsClockwise } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { r4 } from '@/lib/pos/cart'
import {
  computeReturnRefund,
  type ReturnSaleTotals,
} from '@/lib/pos/returns'
import type { PaymentMethod } from '@/types/database-aliases'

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

export function ReturnPicker({
  saleId,
  sale,
  saleItems,
  onSubmit,
  storeCreditEnabled = false,
  hasCustomer = false,
  preselect = [],
}: {
  /** Lines to start with everything left of them chosen (the layaway page's picks). */
  preselect?: string[]
  saleId: string
  /** The sale's stored totals — the refund is a share of these. */
  sale: ReturnSaleTotals
  saleItems: ReturnPickerSaleItem[]
  onSubmit: (
    formData: FormData,
  ) => Promise<{ error?: string; ok?: boolean }>
  /** Tenant has store credit switched on (settings.store_credit_enabled). */
  storeCreditEnabled?: boolean
  /** The sale has an identified customer to credit. */
  hasCustomer?: boolean
}) {
  const { t } = useI18n()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [reason, setReason] = useState<string>('')
  const [refundMethod, setRefundMethod] = useState<PaymentMethod>('cash')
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
        setError(t.pos.return.cantExceed)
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
    if (reason.trim().length < 10) {
      setError(t.pos.return.reasonHelp)
      return
    }
    const fd = new FormData()
    fd.set('sale_id', saleId)
    fd.set('reason', reason)
    fd.set('refund_method', refundMethod)
    fd.set('items_count', String(selectedLines.length))
    selectedLines.forEach((ln, i) => {
      fd.set(`item_${i}_sale_item_id`, ln.sale_item_id)
      fd.set(`item_${i}_quantity`, ln.quantity)
      fd.set(`item_${i}_restock`, ln.restock ? 'on' : '')
    })
    startTransition(async () => {
      const res = await onSubmit(fd)
      if (res.error) setError(res.error)
    })
  }

  if (!remainingAny) {
    return (
      <div className="rounded-md border border-border bg-background/40 p-6 text-center text-sm text-muted">
        {t.pos.return.noEligibleItems}
      </div>
    )
  }

  return (
    <div className="space-y-5">
      {error ? (
        <div className="rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">
          {error}
        </div>
      ) : null}

      <fieldset className="rounded-xl border border-border bg-card p-4">
        <legend className="px-1 text-sm font-semibold text-foreground">
          {t.pos.return.selectItems}
        </legend>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted">
                <th className="px-2 py-2">{t.pos.cart.itemDescription}</th>
                <th className="px-2 py-2 text-right">{t.pos.cart.qty}</th>
                <th className="px-2 py-2 text-right">{t.pos.return.quantity}</th>
                <th className="px-2 py-2 text-right">{t.pos.cart.unitPrice}</th>
                <th className="px-2 py-2 text-right">{t.pos.cart.lineTotal}</th>
                <th className="px-2 py-2 text-center">
                  {t.pos.return.restock}
                </th>
              </tr>
            </thead>
            <tbody>
              {saleItems.map((it, idx) => {
                const remaining = r4(it.quantity - it.returned_qty)
                const ln = lines[it.id]
                // Net value coming back on this line (line discount applied).
                const lineTotal = totals.lineValues[idx] ?? 0
                return (
                  <tr key={it.id} className="border-b border-border/60">
                    <td className="px-2 py-2">
                      <div className="font-medium text-foreground">
                        {it.description}
                      </div>
                    </td>
                    <td className="px-2 py-2 text-right font-mono text-foreground">
                      {it.quantity}
                      <span className="ml-1 text-xs text-muted">
                        (−{it.returned_qty})
                      </span>
                    </td>
                    <td className="px-2 py-2 text-right">
                      <input
                        type="number"
                        step="0.001"
                        min={0}
                        max={remaining}
                        value={ln?.quantity ?? '0'}
                        onChange={(e) =>
                          update(it.id, { quantity: e.target.value })
                        }
                        disabled={remaining <= 0}
                        className="block w-20 rounded-md border border-border bg-card px-2 py-1 text-right text-sm font-mono text-foreground focus:border-blue focus:outline-none disabled:opacity-50"
                      />
                    </td>
                    <td className="px-2 py-2 text-right font-mono text-foreground">
                      {fmtMoney(it.unit_price)}
                    </td>
                    <td className="px-2 py-2 text-right font-mono text-foreground">
                      {fmtMoney(lineTotal)}
                    </td>
                    <td className="px-2 py-2 text-center">
                      <input
                        type="checkbox"
                        checked={ln?.restock ?? true}
                        onChange={(e) =>
                          update(it.id, { restock: e.target.checked })
                        }
                        disabled={!it.has_inventory}
                        className="h-4 w-4 rounded border-border"
                      />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </fieldset>

      <fieldset className="rounded-xl border border-border bg-card p-4">
        <legend className="px-1 text-sm font-semibold text-foreground">
          {t.pos.return.refundSummary}
        </legend>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-sm font-medium text-foreground">
              {t.pos.return.refundMethod}
            </span>
            <select
              value={refundMethod}
              onChange={(e) =>
                setRefundMethod(e.target.value as PaymentMethod)
              }
              className="block w-full rounded-xl border-2 border-border bg-background px-4 py-3 text-sm text-foreground outline-none transition-colors focus:border-blue"
            >
              <option value="cash">{t.pos.payment.methodCash}</option>
              <option value="card">{t.pos.payment.methodCard}</option>
              <option value="check">{t.pos.payment.methodCheck}</option>
              <option value="other">{t.pos.payment.methodOther}</option>
              {/* Only offered with an identified customer — there is no
                  account to credit on an anonymous walk-in sale. */}
              {storeCreditEnabled && hasCustomer ? (
                <option value="store_credit">
                  {t.storeCredit.refundMethod}
                </option>
              ) : null}
            </select>
            {refundMethod === 'store_credit' ? (
              <span className="block text-xs text-muted">
                {t.storeCredit.refundMethodHelp}
              </span>
            ) : null}
            {refundMethod === 'card' ? (
              <span className="block text-xs text-muted">{t.pos.return.cardRefundHelp}</span>
            ) : null}
          </label>
          <div className="rounded-md border border-border bg-background/40 p-3 text-sm">
            <dl className="space-y-0.5 text-xs text-muted">
              <div className="flex justify-between gap-3">
                <dt>{t.pos.return.refundMerchandise}</dt>
                <dd className="font-mono">{fmtMoney(totals.merchandise)}</dd>
              </div>
              {totals.discount > 0 ? (
                <div className="flex justify-between gap-3">
                  <dt>{t.pos.return.refundDiscount}</dt>
                  <dd className="font-mono">−{fmtMoney(totals.discount)}</dd>
                </div>
              ) : null}
              {totals.tax > 0 ? (
                <div className="flex justify-between gap-3">
                  <dt>{t.pos.return.refundTax}</dt>
                  <dd className="font-mono">{fmtMoney(totals.tax)}</dd>
                </div>
              ) : null}
            </dl>
            <div className="mt-1.5 flex items-baseline justify-between gap-3 border-t border-border pt-1.5">
              <span className="text-xs font-semibold text-foreground">
                {t.pos.return.refundTotal}
              </span>
              <span className="font-mono text-base font-semibold text-foreground">
                {fmtMoney(totals.total)}
              </span>
            </div>
            {totals.capped ? (
              <p className="mt-1 text-xs text-warning">
                {t.pos.return.refundCapped}
              </p>
            ) : null}
          </div>
        </div>
        <label className="mt-3 block space-y-1">
          <span className="text-sm font-medium text-foreground">
            {t.pos.return.reason}
          </span>
          <textarea
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="block w-full rounded-xl border-2 border-border bg-background px-4 py-3 text-sm text-foreground outline-none transition-colors focus:border-blue"
          />
          <span className="block text-xs text-muted">
            {t.pos.return.reasonHelp}
          </span>
        </label>
      </fieldset>

      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          disabled={pending || totals.total <= 0}
          onClick={submit}
          className="inline-flex items-center gap-1 rounded-md bg-gold px-4 py-2 text-sm font-medium text-navy hover:bg-gold-2 disabled:opacity-50"
        >
          <ArrowsClockwise size={14} weight="bold" />
          {pending ? t.pos.return.submitting : t.pos.return.submit}
        </button>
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
