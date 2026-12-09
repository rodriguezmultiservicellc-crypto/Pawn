'use client'

import { useEffect, useState, useTransition } from 'react'
import { ArrowsClockwise } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { useVoidReasonOptional } from '@/lib/voids/context'
import { voidReasonReady } from '@/lib/voids/reason'
import type { RemoveItemsPreview, RemoveItemsResult } from '@/app/(staff)/pos/layaways/[id]/actions'
import { Modal, Footer } from './Modal'

type RefundMethod = 'cash' | 'card' | 'store_credit'

/**
 * Take items off an OPEN layaway (patches/0210; Eddy, 2026-12-09). The
 * numbers come from the database's own dry run: the new total and tax on the
 * items left, what stays paid, what is left to pay — or, when the money paid
 * covers the new total, what goes back and how. 'pos.layaway_cancel'.
 */
export function RemoveLayawayItemsDialog({
  layawayId,
  items,
  storeCreditOn,
  onClose,
  onPreview,
  onSubmit,
}: {
  layawayId: string
  /** The lines being taken off. */
  items: Array<{ id: string; description: string; amount: number }>
  /** The layaway has a customer and the shop has store credit on. */
  storeCreditOn: boolean
  onClose: () => void
  onPreview: (layawayId: string, itemIds: string[]) => Promise<RemoveItemsPreview>
  onSubmit: (formData: FormData) => Promise<RemoveItemsResult>
}) {
  const { t } = useI18n()
  const tr = t.pos.layaway.removeItems
  const errors = tr.errors as Record<string, string>
  const reasonOptional = useVoidReasonOptional()
  const [pending, startTransition] = useTransition()
  const [preview, setPreview] = useState<RemoveItemsPreview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [restock, setRestock] = useState(true)
  const [method, setMethod] = useState<RefundMethod>('cash')
  const ids = items.map((i) => i.id)
  const idsKey = ids.join(',')

  useEffect(() => {
    let live = true
    onPreview(layawayId, idsKey.split(',')).then((p) => {
      if (live) setPreview(p)
    })
    return () => {
      live = false
    }
  }, [layawayId, idsKey, onPreview])

  const plan = preview?.ok ? preview : null
  const refund = plan?.refund ?? 0

  function errorText(code: string, detail?: string): string {
    return (errors[code] ?? errors.remove_failed).replace('{detail}', detail ?? '')
  }

  function submit() {
    setError(null)
    const fd = new FormData()
    fd.set('layaway_id', layawayId)
    fd.set('item_ids', JSON.stringify(ids))
    fd.set('reason', reason)
    fd.set('restock_items', restock ? 'on' : '')
    if (refund > 0) fd.set('refund_method', method)
    startTransition(async () => {
      const res = await onSubmit(fd)
      if (!res.ok) setError(errorText(res.error, res.detail))
      else onClose()
    })
  }

  return (
    <Modal title={tr.title} onClose={onClose}>
      {error ? (
        <div className="mb-3 rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">{error}</div>
      ) : null}

      <div className="space-y-4">
        <p className="text-sm text-text-secondary">{tr.help}</p>

        <ul className="divide-y divide-border rounded-md border border-border text-sm">
          {items.map((it) => (
            <li key={it.id} className="flex items-center justify-between gap-3 px-3 py-2">
              <span className="min-w-0 truncate text-foreground">{it.description}</span>
              <span className="font-mono text-foreground">{fmtMoney(it.amount)}</span>
            </li>
          ))}
        </ul>

        {preview == null ? (
          <p className="text-sm text-muted">{tr.loading}</p>
        ) : !preview.ok ? (
          <div className="rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">
            {errorText(preview.error)}
          </div>
        ) : (
          <div className="rounded-md border border-border bg-background/40 p-3 text-sm">
            <dl className="space-y-1">
              <Row label={tr.totalBefore} value={preview.totalBefore} />
              <Row label={tr.itemsValue} value={-preview.merchandise} />
              <Row label={tr.taxAfter} value={preview.taxAfter} />
              <Row label={tr.totalAfter} value={preview.totalAfter} bold />
              <Row label={tr.paid} value={preview.paid} />
              {refund > 0 ? (
                <Row label={tr.refund} value={refund} bold />
              ) : (
                <Row label={tr.balanceAfter} value={preview.balanceAfter} bold />
              )}
            </dl>
            {preview.completes ? <p className="mt-2 text-xs text-success">{tr.paidOff}</p> : null}
          </div>
        )}

        {refund > 0 ? (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-foreground">{tr.refundMethod}</legend>
            <div className="flex flex-wrap gap-2">
              {(['cash', 'card', ...(storeCreditOn ? (['store_credit'] as const) : [])] as RefundMethod[]).map((m) => (
                <label
                  key={m}
                  className={`inline-flex h-10 cursor-pointer items-center rounded-full border px-4 text-sm font-semibold ${
                    method === m ? 'border-navy bg-navy text-white' : 'border-border bg-card text-foreground hover:border-blue'
                  }`}
                >
                  <input type="radio" name="refund-method" value={m} checked={method === m} onChange={() => setMethod(m)} className="sr-only" />
                  {m === 'cash' ? tr.cash : m === 'card' ? tr.card : tr.storeCredit}
                </label>
              ))}
            </div>
            {method === 'card' ? <p className="text-xs text-muted">{tr.cardHelp}</p> : null}
          </fieldset>
        ) : null}

        <label className="block space-y-1">
          <span className="text-sm font-medium text-foreground">
            {tr.reason}
            {reasonOptional ? ` ${t.common.reasonOptional}` : ''}
          </span>
          <textarea
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="block w-full rounded-xl border-2 border-border bg-background px-4 py-3 text-sm text-foreground outline-none transition-colors focus:border-blue"
          />
          {reasonOptional ? null : <span className="block text-xs text-muted">{t.pos.layaway.cancelReasonHelp}</span>}
        </label>

        <label className="flex items-center gap-2 text-sm text-foreground">
          <input
            type="checkbox"
            checked={restock}
            onChange={(e) => setRestock(e.target.checked)}
            className="h-4 w-4 rounded border-border"
          />
          {tr.restock}
        </label>
      </div>

      <Footer>
        <button
          type="button"
          onClick={onClose}
          className="rounded-md border border-border bg-card px-4 py-2 text-sm text-foreground hover:bg-background hover:text-foreground"
        >
          {t.common.cancel}
        </button>
        <button
          type="button"
          disabled={pending || !plan || !voidReasonReady(reason, reasonOptional, 10)}
          onClick={submit}
          className="inline-flex items-center gap-1 rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50"
        >
          <ArrowsClockwise size={14} weight="bold" />
          {pending ? tr.submitting : tr.submit}
        </button>
      </Footer>
    </Modal>
  )
}

function Row({ label, value, bold = false }: { label: string; value: number; bold?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 ${bold ? 'font-semibold text-foreground' : 'text-text-secondary'}`}>
      <dt>{label}</dt>
      <dd className="font-mono">{fmtMoney(value)}</dd>
    </div>
  )
}

function fmtMoney(v: number): string {
  if (!isFinite(v)) return '—'
  return v.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 })
}
