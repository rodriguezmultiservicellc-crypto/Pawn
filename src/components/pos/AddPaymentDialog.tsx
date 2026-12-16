'use client'

import { useState, useTransition } from 'react'
import { CardIdNotice } from '@/components/pos/CardIdNotice'
import { cardIdOr, isCardIdRefusal } from '@/lib/pos/card-id'
import { CashRegister, CreditCard } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { Modal, Footer } from './Modal'
import { CardSlipFields, EMPTY_SLIP, slipComplete, type CardSlip } from './CardSlipFields'
import { TenderSplitPanel, tendersJson, tendersReady, type TenderRow } from './TenderSplitPanel'
import { PAYMENT_REFERENCE_MAX, type PaymentType } from '@/lib/pos/payment-types'

/**
 * What the clerk picks. 'card_machine' is a card run on the shop's own
 * machine (0085); 'type:<id>' one of the shop's payment types and 'split'
 * several tenders, the reader last (patches/0196) — both sent as tenders.
 */
type Choice = string

export function AddPaymentDialog({
  saleId,
  defaultAmount,
  onClose,
  onSubmit,
  paymentTypes = [],
}: {
  saleId: string
  defaultAmount: number
  onClose: () => void
  onSubmit: (
    formData: FormData,
  ) => Promise<{ error?: string; ok?: boolean; change?: number }>
  /** The shop's active payment types (patches/0196). */
  paymentTypes?: PaymentType[]
}) {
  const { t } = useI18n()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [amount, setAmount] = useState<string>(defaultAmount.toFixed(2))
  const [method, setMethod] = useState<Choice>('cash')
  const [slip, setSlip] = useState<CardSlip>(EMPTY_SLIP)
  const [notes, setNotes] = useState<string>('')
  const [reference, setReference] = useState('')
  const [splitRows, setSplitRows] = useState<TenderRow[]>([])
  const [splitReader, setSplitReader] = useState(false)
  const [change, setChange] = useState<number | null>(null)
  const isSplit = method === 'split'
  const typeId = method.startsWith('type:') ? method.slice(5) : null
  const payType = typeId ? (paymentTypes.find((p) => p.id === typeId) ?? null) : null
  const amountNum = parseFloat(amount || '0')
  const asksRef = method === 'check' || payType?.askReference === true

  function submit() {
    setError(null)
    const fd = new FormData()
    fd.set('sale_id', saleId)
    fd.set('amount', amount)
    if (isSplit || payType || (method === 'check' && reference.trim())) {
      // Tenders (patches/0196): Split, a payment type, or a check with its number.
      fd.set('payment_method', 'cash')
      fd.set(
        'tenders',
        isSplit
          ? tendersJson(splitRows)
          : JSON.stringify([
              {
                method: payType ? payType.base : 'check',
                amount: amountNum.toFixed(2),
                type_id: typeId,
                reference: reference.trim() || null,
              },
            ]),
      )
      if (isSplit && splitReader) fd.set('rest_on_reader', '1')
    } else if (method === 'card_machine') {
      fd.set('payment_method', 'card')
      fd.set('card_entry', 'external')
      fd.set('card_last4', slip.last4)
      fd.set('card_brand', slip.brand)
      if (slip.auth_code) fd.set('card_auth_code', slip.auth_code)
    } else {
      fd.set('payment_method', method)
    }
    if (notes) fd.set('notes', notes)
    startTransition(async () => {
      const res = await onSubmit(fd)
      if (res.error) {
        const errors = t.pos.errors as Record<string, string>
        setError(cardIdOr(res.error, errors[res.error] ?? errors.generic))
      } else if ((res.change ?? 0) > 0) setChange(res.change!)
      else onClose()
    })
  }

  const isCard = method === 'card'
  const isMachine = method === 'card_machine'

  if (change != null) {
    return (
      <Modal title={t.pos.payment.title} onClose={onClose}>
        <div className="rounded-xl border-2 border-gold bg-gold/10 px-4 py-5 text-center">
          <div className="text-sm font-semibold text-foreground">{t.tenders.change}</div>
          <div className="mt-1 font-mono text-4xl font-bold text-foreground">
            {change.toLocaleString('en-US', { style: 'currency', currency: 'USD' })}
          </div>
        </div>
        <Footer>
          <button type="button" autoFocus onClick={onClose} className="rounded-md bg-gold px-4 py-2 text-sm font-medium text-navy hover:bg-gold-2">
            {t.pos.layaway.done}
          </button>
        </Footer>
      </Modal>
    )
  }

  return (
    <Modal title={t.pos.payment.title} onClose={onClose}>
      {error && isCardIdRefusal(error) ? (
        <div className="mb-3">
          <CardIdNotice code={error} />
        </div>
      ) : error ? (
        <div className="mb-3 rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">
          {error}
        </div>
      ) : null}

      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-sm font-medium text-foreground">
              {t.pos.payment.amount}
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
          <label className="block space-y-1">
            <span className="text-sm font-medium text-foreground">
              {t.pos.payment.method}
            </span>
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value as Choice)}
              className="block w-full rounded-xl border-2 border-border bg-background px-4 py-3 text-sm text-foreground outline-none transition-colors focus:border-blue"
            >
              <option value="cash">{t.pos.payment.methodCash}</option>
              <option value="card_machine">{t.pos.card.methodMachine}</option>
              <option value="card">{t.pos.card.methodReader}</option>
              <option value="check">{t.pos.payment.methodCheck}</option>
              {paymentTypes.map((p) => (
                <option key={p.id} value={`type:${p.id}`}>
                  {p.name}
                </option>
              ))}
              <option value="other">{t.pos.payment.methodOther}</option>
              <option value="split">{t.tenders.splitMode}</option>
            </select>
          </label>
        </div>

        {isMachine ? <CardSlipFields value={slip} onChange={setSlip} /> : null}
        {asksRef ? (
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
        {isSplit && amountNum > 0 ? (
          <TenderSplitPanel
            due={amountNum}
            types={paymentTypes}
            rows={splitRows}
            onChange={setSplitRows}
            readerAvailable
            restOnReader={splitReader}
            onRestOnReader={setSplitReader}
            disabled={pending}
          />
        ) : null}

        {isCard ? (
          <p className="rounded-md border border-info/30 bg-info/5 p-3 text-sm text-foreground">
            {t.pos.card.readerSalePageHelp}
          </p>
        ) : null}

        <label className="block space-y-1">
          <span className="text-sm font-medium text-foreground">
            {t.pos.payment.noteLabel}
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
          disabled={
            pending ||
            amountNum <= 0 ||
            (isMachine && !slipComplete(slip)) ||
            (isSplit && !tendersReady(amountNum, splitRows, splitReader))
          }
          onClick={submit}
          className="inline-flex items-center gap-1 rounded-md bg-gold px-4 py-2 text-sm font-medium text-navy hover:bg-gold-2 disabled:opacity-50"
        >
          {isCard || isMachine ? (
            <CreditCard size={14} weight="bold" />
          ) : (
            <CashRegister size={14} weight="bold" />
          )}
          {pending
            ? t.pos.payment.submitting
            : isCard
              ? t.pos.payment.runCardPresent
              : isMachine
                ? t.pos.card.record
                : t.pos.payment.submit}
        </button>
      </Footer>
    </Modal>
  )
}
