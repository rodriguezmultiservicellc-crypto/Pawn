'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowCounterClockwise, X } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import { shopDate, shopDateTime } from '@/lib/format/datetime'
import { useVoidReasonOptional } from '@/lib/voids/context'
import { voidReasonReady } from '@/lib/voids/reason'
import { refundLeft, type RefundLine } from '@/lib/pos/refund-lines'
import type { UndoPlan } from '@/lib/pos/return-undo'
import { undoReturnAction } from '@/app/(staff)/pos/sales/[id]/return-undo-actions'
import { Modal, Footer } from './Modal'

export type SaleReturnView = {
  id: string
  number: string
  at: string
  total: number
  reason: string | null
  refunds: RefundLine[]
  undone: boolean
  undoneAt: string | null
  undoReason: string | null
  repaid: Array<{ method: string; amount: number; canceled: boolean }>
  card: {
    status: 'scheduled' | 'sending' | 'sent' | 'failed' | 'canceled'
    amount: number
    refunded: number
    sendAfter: string
    sentAt: string | null
    error: string | null
  } | null
  plan: UndoPlan
}

type CollectMethod = 'cash' | 'card' | 'check' | 'other'
const COLLECT_METHODS: CollectMethod[] = ['cash', 'card', 'check', 'other']

/** Returns of a sale and Undo (patches/0212). */
export function SaleReturnsPanel({ returns, canUndo }: { returns: SaleReturnView[]; canUndo: boolean }) {
  const { t } = useI18n()
  const tr = t.pos.saleReturns
  const timeZone = useShopTimeZone()
  const [undoing, setUndoing] = useState<SaleReturnView | null>(null)

  const methodLabel = (m: string): string =>
    m === 'cash' ? t.pos.payment.methodCash
    : m === 'card' ? t.pos.payment.methodCard
    : m === 'check' ? t.pos.payment.methodCheck
    : m === 'other' ? t.pos.payment.methodOther
    : m === 'store_credit' ? t.storeCredit.refundMethod
    : m

  function cardLine(r: SaleReturnView): string | null {
    const c = r.card
    if (!c) return null
    const amount = fmtMoney(c.amount)
    switch (c.status) {
      case 'scheduled':
        return tr.cardWaiting.replace('{amount}', amount).replace('{time}', shopDateTime(c.sendAfter, timeZone))
      case 'sending':
        return tr.cardSending.replace('{amount}', amount)
      case 'sent':
        return tr.cardSent.replace('{amount}', amount).replace('{date}', c.sentAt ? shopDate(c.sentAt, timeZone) : '')
      case 'failed':
        return tr.cardFailed.replace('{refunded}', fmtMoney(c.refunded)).replace('{amount}', amount).replace('{error}', c.error ?? '')
      case 'canceled':
        return tr.cardCanceled.replace('{amount}', amount)
    }
  }

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card">
      <h2 className="border-b border-border px-5 py-3 text-sm font-bold text-foreground">{tr.title}</h2>
      <ul className="divide-y divide-border">
        {returns.map((r) => {
          const card = cardLine(r)
          return (
            <li key={r.id} className="space-y-1 px-5 py-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`font-mono font-semibold ${r.undone ? 'text-muted line-through' : 'text-foreground'}`}>{r.number}</span>
                  <span className="text-text-secondary">{shopDateTime(r.at, timeZone)}</span>
                  {r.undone ? (
                    <span className="rounded-md bg-warning/15 px-2 py-0.5 text-xs font-semibold text-foreground">
                      {tr.undoneOn.replace('{date}', r.undoneAt ? shopDate(r.undoneAt, timeZone) : '')}
                    </span>
                  ) : null}
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-mono font-semibold text-foreground">−{fmtMoney(r.total)}</span>
                  {canUndo && !r.undone ? (
                    <button
                      type="button"
                      onClick={() => setUndoing(r)}
                      className="inline-flex min-h-10 items-center gap-1 rounded-md border border-border bg-card px-3 text-sm font-semibold text-foreground hover:bg-background"
                    >
                      <ArrowCounterClockwise size={14} weight="bold" />
                      {tr.undo}
                    </button>
                  ) : null}
                </div>
              </div>
              <div className="text-text-secondary">
                {tr.wentBack}{' '}
                {r.refunds.map((l) => `${methodLabel(l.method)} ${fmtMoney(l.amount)}`).join(' · ')}
                {r.reason ? ` — ${r.reason}` : ''}
              </div>
              {card ? (
                <div className={r.card?.status === 'failed' ? 'text-danger' : 'text-text-secondary'}>{card}</div>
              ) : null}
              {r.undone ? (
                <div className="text-text-secondary">
                  {tr.cameBack}{' '}
                  {r.repaid
                    .map((l) => (l.canceled ? tr.canceledLine.replace('{amount}', fmtMoney(l.amount)) : `${methodLabel(l.method)} ${fmtMoney(l.amount)}`))
                    .join(' · ') || '—'}
                  {r.undoReason ? ` — ${r.undoReason}` : ''}
                </div>
              ) : null}
            </li>
          )
        })}
      </ul>
      {undoing ? <UndoReturnDialog ret={undoing} methodLabel={methodLabel} onClose={() => setUndoing(null)} /> : null}
    </section>
  )
}

function UndoReturnDialog({
  ret,
  methodLabel,
  onClose,
}: {
  ret: SaleReturnView
  methodLabel: (m: string) => string
  onClose: () => void
}) {
  const { t } = useI18n()
  const tr = t.pos.saleReturns
  const router = useRouter()
  const reasonOptional = useVoidReasonOptional()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const plan = ret.plan
  // How the money comes back: starts as the ways it went out (card = the
  // card machine), each way once; the last line takes what is left.
  const [ways, setWays] = useState<Array<{ method: CollectMethod; amount: string }>>(() =>
    plan.collectLines.map((l, i, all) => ({ method: l.method as CollectMethod, amount: i < all.length - 1 ? l.amount.toFixed(2) : '' })),
  )
  const typed = ways.slice(0, -1).map((w) => parseFloat(w.amount))
  const last = refundLeft(plan.collect, typed)
  const amounts = ways.length > 0 ? [...typed, last] : []
  const waysOk = plan.collect <= 0 || (ways.length > 0 && amounts.every((a) => Number.isFinite(a) && a > 0))
  const used = new Set(ways.map((w) => w.method))

  function submit() {
    setError(null)
    const fd = new FormData()
    fd.set('return_id', ret.id)
    fd.set('reason', reason)
    fd.set('repaid', JSON.stringify(ways.map((w, i) => ({ method: w.method, amount: amounts[i] }))))
    startTransition(async () => {
      const res = await undoReturnAction(fd)
      if (!res.ok) {
        setError((tr.errors as Record<string, string>)[res.error] ?? tr.errors.return_undo_failed)
        return
      }
      onClose()
      router.refresh()
    })
  }

  return (
    <Modal title={tr.dialogTitle.replace('{n}', ret.number)} onClose={onClose}>
      {error ? <div className="mb-3 rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">{error}</div> : null}
      <div className="space-y-3 text-sm">
        <p className="text-text-secondary">{tr.help}</p>
        {plan.busy ? <p className="text-warning">{tr.errors.return_undo_card_sending}</p> : null}
        {plan.cardCanceled > 0 ? (
          <p className="rounded-md border border-success/40 bg-success/10 px-3 py-2 text-foreground">
            {tr.cancelsCard.replace('{amount}', fmtMoney(plan.cardCanceled))}
          </p>
        ) : null}
        {plan.credit > 0 ? <p className="text-foreground">{tr.takesCredit.replace('{amount}', fmtMoney(plan.credit))}</p> : null}

        {plan.collect > 0 ? (
          <div className="space-y-2 rounded-md border border-border bg-background/40 p-3">
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-semibold text-foreground">{tr.collect}</span>
              <span className="font-mono font-semibold text-foreground">{fmtMoney(plan.collect)}</span>
            </div>
            {ways.map((w, i) => {
              const isLast = i === ways.length - 1
              return (
                <div key={i} className="flex items-center gap-2">
                  <select
                    value={w.method}
                    onChange={(e) => setWays((cur) => cur.map((x, j) => (j === i ? { ...x, method: e.target.value as CollectMethod } : x)))}
                    aria-label={tr.collect}
                    className="h-11 min-w-0 flex-1 rounded-md border border-border bg-card px-2.5 text-sm text-foreground outline-none focus:border-blue"
                  >
                    {COLLECT_METHODS.filter((m) => m === w.method || !used.has(m)).map((m) => (
                      <option key={m} value={m}>{methodLabel(m)}</option>
                    ))}
                  </select>
                  {isLast ? (
                    <span className={`w-24 text-right font-mono font-semibold ${last > 0 ? 'text-foreground' : 'text-danger'}`}>{fmtMoney(last)}</span>
                  ) : (
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      inputMode="decimal"
                      value={w.amount}
                      onChange={(e) => setWays((cur) => cur.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))}
                      aria-label={`${tr.collect}: ${methodLabel(w.method)}`}
                      className="h-11 w-24 rounded-md border border-border bg-card px-2.5 text-right font-mono text-sm text-foreground outline-none focus:border-blue"
                    />
                  )}
                  {ways.length > 1 ? (
                    <button
                      type="button"
                      onClick={() => setWays((cur) => cur.filter((_, j) => j !== i))}
                      aria-label={t.pos.return.splitRemove}
                      title={t.pos.return.splitRemove}
                      className="grid h-11 w-9 shrink-0 place-items-center rounded-md text-muted hover:bg-danger/10 hover:text-danger"
                    >
                      <X size={14} weight="bold" />
                    </button>
                  ) : null}
                </div>
              )
            })}
            {ways.length < COLLECT_METHODS.length ? (
              <button
                type="button"
                onClick={() => {
                  const next = COLLECT_METHODS.find((m) => !used.has(m))
                  if (next) setWays((cur) => [...cur.slice(0, -1).concat(cur.length ? [{ ...cur[cur.length - 1], amount: '' }] : []), { method: next, amount: '' }])
                }}
                className="inline-flex h-10 items-center text-sm font-semibold text-blue hover:underline"
              >
                {t.pos.return.splitAdd}
              </button>
            ) : null}
            <p className="text-xs text-muted">{tr.collectHelp}</p>
          </div>
        ) : (
          <p className="text-text-secondary">{tr.nothingToCollect}</p>
        )}

        <label className="block space-y-1">
          <span className="font-medium text-foreground">
            {tr.reason}
            {reasonOptional ? ` ${t.common.reasonOptional}` : ''}
          </span>
          <textarea
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="block w-full rounded-xl border-2 border-border bg-background px-4 py-3 text-sm text-foreground outline-none focus:border-blue"
          />
        </label>
      </div>
      <Footer>
        <button type="button" onClick={onClose} className="rounded-md border border-border bg-card px-4 py-2 text-sm text-foreground hover:bg-background">
          {t.common.cancel}
        </button>
        <button
          type="button"
          disabled={pending || plan.busy || !waysOk || !voidReasonReady(reason, reasonOptional, 3)}
          onClick={submit}
          className="inline-flex items-center gap-1 rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50"
        >
          <ArrowCounterClockwise size={14} weight="bold" />
          {pending ? tr.submitting : tr.submit}
        </button>
      </Footer>
    </Modal>
  )
}

function fmtMoney(v: number): string {
  if (!isFinite(v)) return '—'
  return v.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 })
}
