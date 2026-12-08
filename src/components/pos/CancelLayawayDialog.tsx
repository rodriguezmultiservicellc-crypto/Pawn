'use client'

import { useState, useTransition } from 'react'
import { ArrowsLeftRight, Prohibit } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { useVoidReasonOptional } from '@/lib/voids/context'
import { voidReasonReady } from '@/lib/voids/reason'
import { defaultCancelFee, planLayawayMove } from '@/lib/pos/layaway-move'
import { Modal, Footer } from './Modal'

/**
 * Cancel a layaway. What the customer paid, less the fee, is REFUNDED in
 * cash, put on their STORE CREDIT (patches/0204), or MOVED to another of
 * their active layaways (patches/0193). The fee starts at the layaway's
 * terms; only 'pos.layaway_cancel_fee' may change it.
 */
export function CancelLayawayDialog({
  layawayId,
  paidTotal,
  cancellationFeePct,
  onClose,
  onSubmit,
  otherLayaways = [],
  onMove,
  onCredit,
  canEditFee = false,
}: {
  /** 'pos.layaway_cancel_fee': may change the fee (else the terms' fee). */
  canEditFee?: boolean
  layawayId: string
  paidTotal: number
  cancellationFeePct: number
  onClose: () => void
  onSubmit: (formData: FormData) => Promise<{ error?: string; ok?: boolean }>
  /** The same customer's other active layaways. */
  otherLayaways?: Array<{ id: string; number: string; balance: number }>
  onMove?: (formData: FormData) => Promise<{ error?: string; ok?: boolean }>
  /** Put paid − fee on the customer's store credit (patches/0204). */
  onCredit?: (formData: FormData) => Promise<{ error?: string; ok?: boolean }>
}) {
  const { t } = useI18n()
  const tl = t.pos.layaway
  const tm = tl.move
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [reason, setReason] = useState<string>('')
  const reasonOptional = useVoidReasonOptional()
  const [restock, setRestock] = useState<boolean>(true)
  const canMove = !!onMove && otherLayaways.length > 0
  const canCredit = !!onCredit
  const modes = (['refund', 'credit', 'move'] as const).filter(
    (m) => m === 'refund' || (m === 'move' ? canMove : canCredit),
  )
  const [mode, setMode] = useState<'refund' | 'move' | 'credit'>('refund')
  const [targetId, setTargetId] = useState<string>(otherLayaways[0]?.id ?? '')
  const termsFee = defaultCancelFee(paidTotal, cancellationFeePct)
  const [feeText, setFeeText] = useState<string>(termsFee.toFixed(2))
  // Without the permission the fee is the terms', whatever the field held.
  const fee = canEditFee ? (feeText.trim() === '' ? NaN : Number(feeText)) : termsFee

  const target = otherLayaways.find((o) => o.id === targetId) ?? null
  const movePlan = planLayawayMove({ paid: paidTotal, fee, targetBalance: target?.balance ?? 0 })
  // Refund and store credit take everything left after the fee: the same
  // plan with no ceiling from another layaway.
  const creditPlan = planLayawayMove({ paid: paidTotal, fee, targetBalance: paidTotal })
  const feeOk = Number.isFinite(fee) && creditPlan.ok

  function submit() {
    setError(null)
    const fd = new FormData()
    fd.set('layaway_id', layawayId)
    fd.set('reason', reason)
    fd.set('restock_items', restock ? 'on' : '')
    if (mode === 'move') fd.set('to_layaway_id', targetId)
    if (canEditFee) fd.set('fee', feeText)
    startTransition(async () => {
      const res =
        mode === 'move' && onMove ? await onMove(fd)
        : mode === 'credit' && onCredit ? await onCredit(fd)
        : await onSubmit(fd)
      if (res.error) setError((tm.errors as Record<string, string>)[res.error] ?? res.error)
      else onClose()
    })
  }

  const moveReady = feeOk && (mode !== 'move' || (movePlan.ok && !!target))

  return (
    <Modal title={tl.cancel} onClose={onClose}>
      {error ? (
        <div className="mb-3 rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">{error}</div>
      ) : null}

      <div className="space-y-4">
        <label className="block space-y-1">
          <span className="text-sm font-medium text-foreground">{tl.cancelReason}{reasonOptional ? ` ${t.common.reasonOptional}` : ''}</span>
          <textarea
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="block w-full rounded-xl border-2 border-border bg-background px-4 py-3 text-sm text-foreground outline-none transition-colors focus:border-blue"
          />
          <span className="block text-xs text-muted">{tl.cancelReasonHelp}</span>
        </label>

        <label className="flex items-center gap-2 text-sm text-foreground">
          <input
            type="checkbox"
            checked={restock}
            onChange={(e) => setRestock(e.target.checked)}
            className="h-4 w-4 rounded border-border"
          />
          {tl.cancelRestockItems}
        </label>

        {modes.length > 1 ? (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-foreground">{tm.what}</legend>
            <div className="flex flex-wrap gap-2">
              {modes.map((m) => (
                <label
                  key={m}
                  className={`inline-flex h-10 cursor-pointer items-center rounded-full border px-4 text-sm font-semibold ${
                    mode === m ? 'border-navy bg-navy text-white' : 'border-border bg-card text-foreground hover:border-blue'
                  }`}
                >
                  <input type="radio" name="cancel-mode" value={m} checked={mode === m} onChange={() => setMode(m)} className="sr-only" />
                  {m === 'refund' ? tm.refund : m === 'credit' ? tm.credit : tm.move}
                </label>
              ))}
            </div>
          </fieldset>
        ) : null}

        {mode === 'move' ? (
          <label className="block space-y-1">
            <span className="text-sm font-medium text-foreground">{tm.target}</span>
            <select
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
              className="block w-full rounded-xl border-2 border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-blue"
            >
              {otherLayaways.map((o) => (
                <option key={o.id} value={o.id}>
                  {tm.targetOption.replace('{number}', o.number || '—').replace('{balance}', fmtMoney(o.balance))}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        {/* The fee: the layaway's terms; changed only with
            'pos.layaway_cancel_fee' (the server checks it too). */}
        <label className="block space-y-1">
          <span className="text-sm font-medium text-foreground">{tm.fee}</span>
          {canEditFee ? (
            <input
              type="number"
              step="0.01"
              min={0}
              max={paidTotal}
              inputMode="decimal"
              value={feeText}
              onChange={(e) => setFeeText(e.target.value)}
              className="block w-40 rounded-xl border-2 border-border bg-background px-3 py-2 text-right font-mono text-sm text-foreground outline-none focus:border-blue"
            />
          ) : (
            <span className="block w-40 rounded-xl border-2 border-border bg-background/40 px-3 py-2 text-right font-mono text-sm text-foreground">
              {fmtMoney(termsFee)}
            </span>
          )}
          <span className="block text-xs text-muted">
            {!feeOk ? tm.errors.move_bad_fee : canEditFee ? tm.feeHelp : tm.feeLocked}
          </span>
        </label>

        {mode === 'move' ? (
          <div className="space-y-3">
            {movePlan.ok ? (
              <div className="rounded-md border border-border bg-background/40 p-3 text-sm">
                <div className="grid grid-cols-3 gap-3">
                  <Figure label={tm.fee} value={movePlan.fee} />
                  <Figure label={tm.moved} value={movePlan.moved} />
                  <Figure label={tm.refunded} value={movePlan.refund} />
                </div>
                {movePlan.refund > 0 ? <p className="mt-2 text-xs text-muted">{tm.overNote}</p> : null}
              </div>
            ) : null}
          </div>
        ) : mode === 'credit' ? (
          <div className="space-y-3">
            {creditPlan.ok ? (
              <div className="rounded-md border border-border bg-background/40 p-3 text-sm">
                <div className="grid grid-cols-2 gap-3">
                  <Figure label={tm.fee} value={creditPlan.fee} />
                  <Figure label={tm.credited} value={creditPlan.moved} />
                </div>
                <p className="mt-2 text-xs text-muted">{tm.creditHelp}</p>
              </div>
            ) : null}
          </div>
        ) : creditPlan.ok ? (
          <div className="rounded-md border border-border bg-background/40 p-3 text-sm">
            <div className="grid grid-cols-2 gap-3">
              <Figure label={tl.cancelFeePreview} value={creditPlan.fee} />
              <Figure label={tl.cancelRefundPreview} value={creditPlan.moved} />
            </div>
          </div>
        ) : null}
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
          disabled={pending || !voidReasonReady(reason, reasonOptional, 10) || !moveReady}
          onClick={submit}
          className="inline-flex items-center gap-1 rounded-md border border-danger/30 bg-danger/5 px-4 py-2 text-sm font-medium text-danger hover:bg-danger/10 disabled:opacity-50"
        >
          {mode === 'move' ? <ArrowsLeftRight size={14} weight="bold" /> : <Prohibit size={14} weight="bold" />}
          {mode === 'move' ? tm.submit : mode === 'credit' ? tm.creditSubmit : tl.cancel}
        </button>
      </Footer>
    </Modal>
  )
}

function Figure({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <div className="text-xs text-muted">{label}</div>
      <div className="font-mono text-foreground">{fmtMoney(value)}</div>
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
