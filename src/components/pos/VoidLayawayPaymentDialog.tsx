'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Prohibit } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { useVoidReasonOptional } from '@/lib/voids/context'
import { voidReasonReady } from '@/lib/voids/reason'
import { formatMoney } from '@/lib/format/money'
import { voidLayawayPaymentAction } from '@/app/(staff)/pos/layaways/[id]/actions'
import type { LayawayDetailPayment } from '@/app/(staff)/pos/layaways/[id]/content'
import { Modal, Footer } from './Modal'

/**
 * Void one layaway payment (patches/0164) — with a reason, and for a payment
 * made together with other layaways, optionally the whole visit (on by
 * default: one receipt, one visit).
 */
export function VoidLayawayPaymentDialog({
  payment,
  onClose,
  reopens = false,
}: {
  payment: LayawayDetailPayment
  onClose: () => void
  /** The layaway is paid off: the void reopens it (patches/0205). */
  reopens?: boolean
}) {
  const { t } = useI18n()
  const tl = t.pos.layaway
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [reason, setReason] = useState('')
  const reasonOptional = useVoidReasonOptional()
  const [wholeVisit, setWholeVisit] = useState(payment.paid_with.length > 0)
  const [error, setError] = useState<string | null>(null)

  function submit() {
    setError(null)
    startTransition(async () => {
      const res = await voidLayawayPaymentAction({ payment_id: payment.id, whole_visit: wholeVisit, reason })
      if (!res.ok) {
        setError(tl.voidErrors[res.error] ?? tl.voidErrors.generic)
        return
      }
      router.refresh()
      onClose()
    })
  }

  return (
    <Modal title={tl.voidTitle} onClose={onClose}>
      <p className="mb-3 text-sm text-foreground">
        <span className="font-mono font-bold">{formatMoney(payment.amount)}</span>
        {' · '}
        {new Date(payment.occurred_at).toLocaleString()}
      </p>
      <p className="mb-3 text-sm text-muted">{tl.voidHelp}</p>
      {payment.reader ? (
        <p className="mb-3 rounded-md border border-warning/30 bg-warning/5 px-3 py-2 text-sm text-foreground">
          {tl.voidReaderRefund.replace('{amount}', formatMoney(payment.amount))}
        </p>
      ) : null}
      {reopens ? (
        <p className="mb-3 rounded-md border border-warning/30 bg-warning/5 px-3 py-2 text-sm text-foreground">{tl.voidReopens}</p>
      ) : null}
      {error ? (
        <div role="alert" className="mb-3 rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">
          {error}
        </div>
      ) : null}
      <label className="block space-y-1">
        <span className="text-sm font-medium text-foreground">{tl.voidReason}{reasonOptional ? ` ${t.common.reasonOptional}` : ''}</span>
        <textarea
          rows={2}
          value={reason}
          maxLength={500}
          onChange={(e) => setReason(e.target.value)}
          className="block w-full rounded-xl border-2 border-border bg-background px-4 py-3 text-sm text-foreground outline-none transition-colors focus:border-blue"
        />
      </label>
      {payment.paid_with.length > 0 ? (
        <label className="mt-3 flex items-start gap-2 text-sm text-foreground">
          <input
            type="checkbox"
            checked={wholeVisit}
            onChange={(e) => setWholeVisit(e.target.checked)}
            className="mt-1 h-4 w-4 accent-gold"
          />
          <span>{tl.voidWholeVisit.replace('{numbers}', payment.paid_with.join(', '))}</span>
        </label>
      ) : null}
      <Footer>
        <button
          type="button"
          onClick={onClose}
          className="rounded-md border border-border bg-card px-4 py-2 text-sm text-foreground hover:bg-background"
        >
          {t.common.cancel}
        </button>
        <button
          type="button"
          disabled={pending || !voidReasonReady(reason, reasonOptional, 3)}
          onClick={submit}
          className="inline-flex items-center gap-1 rounded-md bg-danger px-4 py-2 text-sm font-medium text-white hover:brightness-110 disabled:opacity-50"
        >
          <Prohibit size={14} weight="bold" />
          {pending ? t.pos.payment.submitting : tl.voidSubmit}
        </button>
      </Footer>
    </Modal>
  )
}
