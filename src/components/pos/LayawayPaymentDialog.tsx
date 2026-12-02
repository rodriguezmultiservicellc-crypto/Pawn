'use client'

import { useRef, useState, useTransition } from 'react'
import { CashRegister } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import type { PaymentMethod } from '@/types/database-aliases'
import { cashApplied, cashChange, moneyCents } from '@/lib/pos/cash-change'
import { Modal, Footer } from './Modal'
import { CashReceivedBox, cashReceivedOk } from './CashReceivedBox'
import { TicketReaderPanel } from './TicketReaderPanel'
import type { StartTicketReaderResult } from '@/lib/pos/reader-charges-server'

const money = (cents: number) =>
  (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 })

const inputCls =
  'block w-full rounded-xl border-2 bg-background px-4 py-3 font-mono text-sm text-foreground outline-none transition-colors focus:border-blue'

/**
 * Take a layaway payment. Cash: the clerk types what the customer handed
 * over; the payment is that, up to the balance (or the amount the clerk
 * sets), and the change shows before the receipt (lib/pos/cash-change).
 * Only the applied amount is booked.
 * Card: on the shop's reader when one is paired (patches/0184 — booked only
 * once the card is approved), or recorded from the card machine's slip.
 */
export function LayawayPaymentDialog({
  layawayId,
  balance,
  onClose,
  onSubmit,
  onPaid,
  reader = null,
  testMode = false,
  onStartReader,
}: {
  layawayId: string
  /** What is still owed on the layaway. */
  balance: number
  onClose: () => void
  onSubmit: (formData: FormData) => Promise<{ error?: string; ok?: boolean }>
  /** After the payment went through (and the change was handed back). */
  onPaid: () => void
  /** The shop's paired card reader, or null. */
  reader?: { label: string | null } | null
  testMode?: boolean
  /** Charge this payment on the reader (startLayawayPaymentOnReaderAction). */
  onStartReader?: (formData: FormData) => Promise<StartTicketReaderResult>
}) {
  const { t } = useI18n()
  const tl = t.pos.layaway
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [method, setMethod] = useState<PaymentMethod>('cash')
  const [received, setReceived] = useState('')
  // null = follow the cash received (capped at the balance), or the balance.
  const [amountTyped, setAmountTyped] = useState<string | null>(null)
  const [notes, setNotes] = useState('')
  const [changeGiven, setChangeGiven] = useState<{ change: number; received: number; paid: number } | null>(null)
  const canReader = !!reader && !!onStartReader
  const [cardMode, setCardMode] = useState<'reader' | 'machine'>(canReader ? 'reader' : 'machine')
  const [readerFd, setReaderFd] = useState<FormData | null>(null)
  const closeAsk = useRef<() => boolean>(() => true)

  const balanceCents = Math.round(balance * 100)
  const isCash = method === 'cash'
  const receivedCents = isCash ? moneyCents(received) : NaN
  const hasReceived = isCash && Number.isFinite(receivedCents)
  const amountCents =
    amountTyped !== null
      ? moneyCents(amountTyped)
      : hasReceived
        ? cashApplied(receivedCents, balanceCents)
        : balanceCents
  const amountShown = amountTyped ?? (Number.isFinite(amountCents) ? (amountCents / 100).toFixed(2) : '')
  const changeCents = hasReceived ? cashChange(receivedCents, amountCents).changeCents : 0

  const badAmount = !Number.isFinite(amountCents) || amountCents <= 0
  const overBalance = Number.isFinite(amountCents) && amountCents > balanceCents
  const blocked = badAmount || overBalance || (isCash && !cashReceivedOk(received, amountCents))

  const onReader = method === 'card' && canReader && cardMode === 'reader'
  const errors = t.pos.errors as Record<string, string>

  function submit() {
    if (blocked) return
    setError(null)
    const fd = new FormData()
    fd.set('layaway_id', layawayId)
    fd.set('amount', (amountCents / 100).toFixed(2))
    fd.set('payment_method', method)
    if (notes) fd.set('notes', notes)
    if (onReader) {
      setReaderFd(fd)
      return
    }
    startTransition(async () => {
      const res = await onSubmit(fd)
      if (res.error) {
        setError(res.error)
        return
      }
      if (changeCents > 0) {
        setChangeGiven({ change: changeCents, received: receivedCents, paid: amountCents })
        return
      }
      onClose()
      onPaid()
    })
  }

  if (changeGiven) {
    const done = () => {
      onClose()
      onPaid()
    }
    return (
      <Modal title={tl.paymentRecorded} onClose={done}>
        <div className="rounded-xl border-2 border-gold bg-gold/10 px-4 py-5 text-center">
          <div className="text-sm font-semibold text-foreground">{tl.giveChange}</div>
          <div className="mt-1 font-mono text-4xl font-bold text-foreground">{money(changeGiven.change)}</div>
          <div className="mt-2 text-sm text-text-secondary">
            {tl.changeSummary.replace('{received}', money(changeGiven.received)).replace('{paid}', money(changeGiven.paid))}
          </div>
        </div>
        <Footer>
          <button
            type="button"
            autoFocus
            onClick={done}
            className="rounded-md bg-gold px-4 py-2 text-sm font-medium text-navy hover:bg-gold-2"
          >
            {tl.done}
          </button>
        </Footer>
      </Modal>
    )
  }

  if (readerFd && onStartReader && reader) {
    const fd = readerFd
    return (
      <Modal
        title={t.pos.card.dialogTitle.replace('{total}', money(amountCents))}
        onClose={() => {
          if (closeAsk.current()) onClose()
        }}
      >
        <TicketReaderPanel
          amount={amountCents / 100}
          readerName={reader.label ?? t.pos.card.modeReader}
          testMode={testMode}
          start={() => onStartReader(fd)}
          translateError={(code) => errors[code] ?? errors.generic}
          registerClose={(fn) => {
            closeAsk.current = fn
          }}
          onBack={() => {
            closeAsk.current = () => true
            setReaderFd(null)
          }}
          onDone={() => {
            onClose()
            onPaid()
          }}
        />
      </Modal>
    )
  }

  return (
    <Modal title={tl.addPaymentTitle} onClose={onClose}>
      {error ? (
        <div className="mb-3 rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">
          {(t.pos.errors as Record<string, string>)[error] ?? error}
        </div>
      ) : null}
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <div className="flex items-center justify-between rounded-xl border border-border bg-background/50 px-4 py-2 text-sm">
          <span className="text-muted">{tl.balanceRemaining}</span>
          <span className="font-mono text-base font-bold text-foreground">{money(balanceCents)}</span>
        </div>

        <label className="block space-y-1">
          <span className="text-sm font-medium text-foreground">{t.pos.payment.method}</span>
          <select
            value={method}
            onChange={(e) => {
              setMethod(e.target.value as PaymentMethod)
              setAmountTyped(null)
            }}
            className="block w-full rounded-xl border-2 border-border bg-background px-4 py-3 text-sm text-foreground outline-none transition-colors focus:border-blue"
          >
            <option value="cash">{t.pos.payment.methodCash}</option>
            <option value="card">{t.pos.payment.methodCard}</option>
            <option value="check">{t.pos.payment.methodCheck}</option>
            <option value="other">{t.pos.payment.methodOther}</option>
          </select>
        </label>

        {method === 'card' && canReader ? (
          <div role="radiogroup" aria-label={t.pos.card.modeReader} className="inline-flex overflow-hidden rounded-md border border-foreground">
            {(['reader', 'machine'] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={cardMode === m}
                onClick={() => setCardMode(m)}
                className={`h-11 border-l border-foreground px-4 text-sm font-bold first:border-l-0 ${
                  cardMode === m ? 'bg-foreground text-white' : 'bg-card text-foreground hover:bg-background'
                }`}
              >
                {m === 'reader' ? t.pos.card.modeReader : t.pos.card.modeMachine}
              </button>
            ))}
          </div>
        ) : null}

        <label className="block space-y-1">
          <span className="text-sm font-medium text-foreground">{isCash ? tl.applyToLayaway : t.pos.payment.amount}</span>
          <input
            inputMode="decimal"
            value={amountShown}
            aria-invalid={badAmount || overBalance}
            onChange={(e) => setAmountTyped(e.target.value.replace(/[^\d.]/g, ''))}
            className={`${inputCls} ${badAmount || overBalance ? 'border-danger' : 'border-border'}`}
          />
          {amountTyped !== null ? (
            <button type="button" onClick={() => setAmountTyped(null)} className="text-xs text-blue hover:underline">
              {hasReceived ? tl.applyFromCash : tl.payBalance}
            </button>
          ) : null}
        </label>
        {overBalance ? (
          <p role="alert" className="text-sm text-danger">
            {tl.overBalance.replace('{balance}', money(balanceCents))}
          </p>
        ) : null}
        {isCash ? (
          <CashReceivedBox
            received={received}
            onChange={setReceived}
            paymentCents={Number.isFinite(amountCents) ? amountCents : 0}
          />
        ) : null}

        <label className="block space-y-1">
          <span className="text-sm font-medium text-foreground">{t.pos.payment.noteLabel}</span>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="block w-full rounded-xl border-2 border-border bg-background px-4 py-3 text-sm text-foreground outline-none transition-colors focus:border-blue"
          />
        </label>
        <Footer>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-border bg-card px-4 py-2 text-sm text-foreground hover:bg-background hover:text-foreground"
          >
            {t.common.cancel}
          </button>
          <button
            type="submit"
            disabled={pending || blocked}
            className="inline-flex items-center gap-1 rounded-md bg-gold px-4 py-2 text-sm font-medium text-navy hover:bg-gold-2 disabled:opacity-50"
          >
            <CashRegister size={14} weight="bold" />
            {pending
              ? t.pos.payment.submitting
              : onReader
                ? t.pos.card.sendToReader.replace('{total}', money(Number.isFinite(amountCents) ? amountCents : 0))
                : tl.payAmount.replace('{amount}', money(Number.isFinite(amountCents) ? amountCents : 0))}
          </button>
        </Footer>
      </form>
    </Modal>
  )
}
