'use client'

import { useRef, useState, useTransition } from 'react'
import { CheckCircle, Upload } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { fitInputFiles } from '@/lib/uploads/fit-photo'
import { Modal, Footer } from '@/components/pawn/RecordPaymentDialog'
import type { PaymentMethod } from '@/types/database-aliases'
import { TenderSplitPanel, tendersJson, tendersReady, type TenderRow } from '@/components/pos/TenderSplitPanel'
import { PAYMENT_REFERENCE_MAX, type PaymentType } from '@/lib/pos/payment-types'

/**
 * Pickup: who took it, and the money paid — one tender (cash, card, check or
 * one of the shop's payment types, with its reference) or Split, several
 * tenders on one payment (patches/0196). Every payment is sent as tenders.
 */
export function RecordPickupDialog({
  ticketId,
  balanceDue,
  onClose,
  onSubmit,
  paymentTypes = [],
}: {
  /** The shop's active payment types (patches/0196). */
  paymentTypes?: PaymentType[]
  ticketId: string
  /** Outstanding balance due at pickup; null when no quote was set. */
  balanceDue: number | null
  onClose: () => void
  onSubmit: (
    formData: FormData,
  ) => Promise<{ error?: string; ok?: boolean }>
}) {
  const { t } = useI18n()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [name, setName] = useState<string>('')
  const [idCheck, setIdCheck] = useState<string>('')
  const [amount, setAmount] = useState<string>(
    balanceDue != null ? balanceDue.toFixed(2) : '0.00',
  )
  // 'cash' | 'card' | 'check' | 'other' | 'type:<id>'
  const [methodKey, setMethodKey] = useState<string>('cash')
  const typeId = methodKey.startsWith('type:') ? methodKey.slice(5) : null
  const payType = typeId ? (paymentTypes.find((p) => p.id === typeId) ?? null) : null
  const method: PaymentMethod = payType ? payType.base : (methodKey as PaymentMethod)
  const asksRef = method === 'check' || payType?.askReference === true
  const [reference, setReference] = useState('')
  const [split, setSplit] = useState(false)
  const [splitRows, setSplitRows] = useState<TenderRow[]>([])
  const [notes, setNotes] = useState<string>('')
  const sigRef = useRef<HTMLInputElement>(null)
  const [sigFileName, setSigFileName] = useState<string | null>(null)

  const [sigBusy, setSigBusy] = useState(false)

  // A photographed signature: HEIC becomes JPEG and a big photo shrinks
  // (lib/uploads/fit-photo); a PDF goes as it is.
  async function onSigChange(e: React.ChangeEvent<HTMLInputElement>) {
    setSigBusy(true)
    try {
      const [f] = await fitInputFiles(e.currentTarget, t.common.preparingPhoto)
      setSigFileName(f ? f.name : null)
    } finally {
      setSigBusy(false)
    }
  }

  function submit() {
    setError(null)
    const fd = new FormData()
    fd.set('ticket_id', ticketId)
    fd.set('pickup_by_name', name)
    if (idCheck) fd.set('pickup_id_check', idCheck)
    fd.set('paid_amount', amount || '0')
    fd.set('payment_method', 'cash')
    const paid = Number(amount || '0')
    if (paid > 0) {
      fd.set(
        'tenders',
        split
          ? tendersJson(splitRows)
          : JSON.stringify([
              { method, amount: paid.toFixed(2), type_id: typeId, reference: asksRef ? reference.trim() || null : null },
            ]),
      )
    }
    if (notes) fd.set('notes', notes)
    const sig = sigRef.current?.files?.[0]
    if (sig) fd.set('signature_file', sig)
    startTransition(async () => {
      const res = await onSubmit(fd)
      if (res.error) setError(res.error)
      else onClose()
    })
  }

  const trimmedName = name.trim()
  const paidNum = Number(amount || '0')
  const canSubmit =
    trimmedName.length >= 2 && !sigBusy && (!split || paidNum <= 0 || tendersReady(paidNum, splitRows, false, false))

  return (
    <Modal title={t.repair.dialogs.recordPickup.title} onClose={onClose}>
      {error ? (
        <div className="mb-3 rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">
          {error}
        </div>
      ) : null}
      <p className="mb-3 text-sm text-muted">
        {t.repair.dialogs.recordPickup.body}
      </p>
      <div className="space-y-4">
        <label className="block space-y-1">
          <span className="text-sm font-medium text-foreground">
            {t.repair.dialogs.recordPickup.pickupBy} *
          </span>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="block w-full rounded-xl border-2 border-border bg-background px-4 py-3 text-sm text-foreground outline-none transition-colors focus:border-blue"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-sm font-medium text-foreground">
            {t.repair.dialogs.recordPickup.idCheck}
          </span>
          <input
            type="text"
            value={idCheck}
            onChange={(e) => setIdCheck(e.target.value)}
            placeholder={t.repair.dialogs.recordPickup.idCheckPlaceholder}
            className="block w-full rounded-xl border-2 border-border bg-background px-4 py-3 text-sm text-foreground outline-none transition-colors focus:border-blue"
          />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-sm font-medium text-foreground">
              {t.repair.dialogs.recordPickup.amount}
            </span>
            <input
              type="number"
              step="0.01"
              min={0}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="block w-full rounded-xl border-2 border-border bg-background px-4 py-3 text-sm text-foreground outline-none transition-colors focus:border-blue"
            />
          </label>
          {split ? (
            <div className="flex items-end">
              <button type="button" onClick={() => setSplit(false)} className="text-sm font-semibold text-blue hover:underline">
                {t.tenders.oneMode}
              </button>
            </div>
          ) : (
          <label className="block space-y-1">
            <span className="text-sm font-medium text-foreground">
              {t.repair.dialogs.recordPickup.method}
            </span>
            <select
              value={methodKey}
              onChange={(e) => setMethodKey(e.target.value)}
              className="block w-full rounded-xl border-2 border-border bg-background px-4 py-3 text-sm text-foreground outline-none transition-colors focus:border-blue"
            >
              <option value="cash">{t.pawn.payment.methodCash}</option>
              <option value="card">{t.pawn.payment.methodCard}</option>
              <option value="check">{t.pawn.payment.methodCheck}</option>
              {paymentTypes.map((p) => (
                <option key={p.id} value={`type:${p.id}`}>
                  {p.name}
                </option>
              ))}
              <option value="other">{t.pawn.payment.methodOther}</option>
            </select>
            <button type="button" onClick={() => setSplit(true)} className="text-xs font-semibold text-blue hover:underline">
              {t.tenders.splitMode}
            </button>
          </label>
          )}
        </div>
        {!split && asksRef ? (
          <label className="block space-y-1">
            <span className="text-sm font-medium text-foreground">{method === 'check' ? t.tenders.checkNumber : t.tenders.reference}</span>
            <input
              value={reference}
              maxLength={PAYMENT_REFERENCE_MAX}
              onChange={(e) => setReference(e.target.value)}
              className="block w-full rounded-xl border-2 border-border bg-background px-4 py-3 text-sm text-foreground outline-none transition-colors focus:border-blue"
            />
          </label>
        ) : null}
        {split && paidNum > 0 ? (
          <TenderSplitPanel
            due={paidNum}
            types={paymentTypes}
            rows={splitRows}
            onChange={setSplitRows}
            readerAvailable={false}
            restOnReader={false}
            onRestOnReader={() => undefined}
            disabled={pending}
            cardSlip={false}
          />
        ) : null}

        <div>
          <span className="block text-sm font-medium text-foreground">
            {t.repair.dialogs.recordPickup.signature}
          </span>
          <p className="mb-1 text-xs text-muted">
            {t.repair.dialogs.recordPickup.signatureHelp}
          </p>
          <button
            type="button"
            onClick={() => sigRef.current?.click()}
            className="inline-flex items-center gap-1 rounded-md border border-dashed border-border bg-card px-3 py-2 text-sm font-medium text-foreground hover:bg-background hover:text-foreground"
          >
            <Upload size={14} weight="bold" />
            {sigFileName ?? t.common.upload}
          </button>
          <input
            ref={sigRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf,.jpg,.jpeg,.png,.webp,.heic,.heif,.pdf"
            onChange={onSigChange}
            className="sr-only"
          />
        </div>

        <label className="block space-y-1">
          <span className="text-sm font-medium text-foreground">
            {t.repair.dialogs.recordPickup.notes}
          </span>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="block w-full rounded-xl border-2 border-border bg-background px-4 py-3 text-sm text-foreground outline-none transition-colors focus:border-blue"
          />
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
          disabled={pending || !canSubmit}
          onClick={submit}
          className="inline-flex items-center gap-1 rounded-md bg-success px-4 py-2 text-sm text-white font-medium hover:bg-success-deep disabled:opacity-50"
        >
          <CheckCircle size={14} weight="bold" />
          {pending ? t.common.saving : t.repair.actions.recordPickup}
        </button>
      </Footer>
    </Modal>
  )
}
