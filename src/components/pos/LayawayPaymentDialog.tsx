'use client'

import { useRef, useState, useTransition } from 'react'
import { CardIdNotice } from '@/components/pos/CardIdNotice'
import { isCardIdRefusal } from '@/lib/pos/card-id'
import { CashRegister } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import type { PaymentMethod } from '@/types/database-aliases'
import { cashApplied, cashChange, moneyCents } from '@/lib/pos/cash-change'
import { Modal, Footer } from './Modal'
import { CashReceivedBox, cashReceivedOk } from './CashReceivedBox'
import { TicketReaderPanel } from './TicketReaderPanel'
import type { StartTicketReaderResult } from '@/lib/pos/reader-charges-server'
import { CardSlipFields, EMPTY_SLIP, slipComplete, type CardSlip } from './CardSlipFields'
import { TenderSplitPanel, tenderPlan, tendersJson, tendersReady, type TenderRow } from './TenderSplitPanel'
import { PAYMENT_REFERENCE_MAX, type PaymentType } from '@/lib/pos/payment-types'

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
 * The shop's payment types (Zelle…) are in the list, and Split takes several
 * tenders, the reader last (patches/0196). Every counter payment is sent as
 * tenders and booked by layaway_add_tenders.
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
  paymentTypes = [],
}: {
  /** The shop's active payment types (patches/0196). */
  paymentTypes?: PaymentType[]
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
  // 'cash' | 'card' | 'check' | 'other' | 'type:<id>' (a shop payment type).
  const [methodKey, setMethodKey] = useState<string>('cash')
  const typeId = methodKey.startsWith('type:') ? methodKey.slice(5) : null
  const payType = typeId ? (paymentTypes.find((p) => p.id === typeId) ?? null) : null
  const method: PaymentMethod = payType ? payType.base : (methodKey as PaymentMethod)
  const [reference, setReference] = useState('')
  const [slip, setSlip] = useState<CardSlip>(EMPTY_SLIP)
  // Split (patches/0196): several tenders on one payment.
  const [split, setSplit] = useState(false)
  const [splitAmount, setSplitAmount] = useState<string>(balance.toFixed(2))
  const [splitRows, setSplitRows] = useState<TenderRow[]>([])
  const [splitReader, setSplitReader] = useState(false)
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
  const onReader = method === 'card' && !payType && canReader && cardMode === 'reader'
  const needsSlip = method === 'card' && !onReader
  const asksRef = method === 'check' || payType?.askReference === true
  const blocked =
    badAmount || overBalance || (isCash && !cashReceivedOk(received, amountCents)) || (needsSlip && !slipComplete(slip))

  const splitCents = moneyCents(splitAmount)
  const splitDue = Number.isFinite(splitCents) ? splitCents / 100 : 0
  const splitBlocked =
    !Number.isFinite(splitCents) || splitCents <= 0 || splitCents > balanceCents || !tendersReady(splitDue, splitRows, splitReader)
  const errors = t.pos.errors as Record<string, string>

  function submitSplit() {
    if (splitBlocked) return
    setError(null)
    const fd = new FormData()
    fd.set('layaway_id', layawayId)
    fd.set('amount', splitDue.toFixed(2))
    fd.set('payment_method', 'cash')
    if (notes) fd.set('notes', notes)
    const plan = splitRows.length ? tenderPlan(splitDue, splitRows) : null
    const rest = plan ? (plan.ok ? plan.remaining : 0) : splitDue
    const toReader = (amount: number) => {
      const rfd = new FormData()
      rfd.set('layaway_id', layawayId)
      rfd.set('amount', amount.toFixed(2))
      rfd.set('payment_method', 'card')
      if (notes) rfd.set('notes', notes)
      setReaderFd(rfd)
    }
    // Only the reader: nothing to book first.
    if (splitRows.length === 0) {
      toReader(splitDue)
      return
    }
    fd.set('tenders', tendersJson(splitRows))
    if (splitReader && rest > 0) fd.set('rest_on_reader', '1')
    startTransition(async () => {
      const res = (await onSubmit(fd)) as { error?: string; ok?: boolean; remaining?: number; change?: number }
      if (res.error) {
        setError(res.error)
        return
      }
      // The other tenders are booked; the reader takes what they left.
      if (splitReader && (res.remaining ?? 0) > 0) {
        toReader(res.remaining!)
        return
      }
      if ((res.change ?? 0) > 0) {
        const changeC = Math.round(res.change! * 100)
        setChangeGiven({ change: changeC, received: splitCents + changeC, paid: splitCents })
        return
      }
      onClose()
      onPaid()
    })
  }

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
    // One tender, booked like a split of one (patches/0196): the card
    // machine's slip and the payment type ride with it.
    fd.set(
      'tenders',
      JSON.stringify([
        {
          method,
          amount: (amountCents / 100).toFixed(2),
          type_id: typeId,
          reference: asksRef ? reference.trim() || null : null,
          ...(method === 'card' ? { last4: slip.last4, brand: slip.brand, auth_code: slip.auth_code || null } : {}),
        },
      ]),
    )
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
    // What THIS card charge is: the whole payment, or what a split left for
    // the reader — never the one-payment field's amount.
    const readerCents = moneyCents(String(fd.get('amount') ?? ''))
    return (
      <Modal
        title={t.pos.card.dialogTitle.replace('{total}', money(readerCents))}
        onClose={() => {
          if (closeAsk.current()) onClose()
        }}
      >
        <TicketReaderPanel
          amount={readerCents / 100}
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
      {error && isCardIdRefusal(error) ? (
        <div className="mb-3">
          <CardIdNotice code={error} />
        </div>
      ) : error ? (
        <div className="mb-3 rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">
          {(t.pos.errors as Record<string, string>)[error] ?? error}
        </div>
      ) : null}
      <div role="radiogroup" aria-label={t.tenders.mode} className="mb-4 inline-flex overflow-hidden rounded-md border border-foreground">
        {([false, true] as const).map((m) => (
          <button
            key={String(m)}
            type="button"
            role="radio"
            aria-checked={split === m}
            onClick={() => setSplit(m)}
            className={`h-10 border-l border-foreground px-4 text-sm font-bold first:border-l-0 ${
              split === m ? 'bg-foreground text-white' : 'bg-card text-foreground hover:bg-background'
            }`}
          >
            {m ? t.tenders.splitMode : t.tenders.oneMode}
          </button>
        ))}
      </div>
      {split ? (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            submitSplit()
          }}
        >
          <div className="flex items-center justify-between rounded-xl border border-border bg-background/50 px-4 py-2 text-sm">
            <span className="text-muted">{tl.balanceRemaining}</span>
            <span className="font-mono text-base font-bold text-foreground">{money(balanceCents)}</span>
          </div>
          <label className="block space-y-1">
            <span className="text-sm font-medium text-foreground">{t.tenders.payNow}</span>
            <input
              inputMode="decimal"
              value={splitAmount}
              onChange={(e) => setSplitAmount(e.target.value.replace(/[^\d.]/g, ''))}
              className={`${inputCls} ${Number.isFinite(splitCents) && splitCents > 0 && splitCents <= balanceCents ? 'border-border' : 'border-danger'}`}
            />
          </label>
          <TenderSplitPanel
            due={splitDue}
            types={paymentTypes}
            rows={splitRows}
            onChange={setSplitRows}
            readerAvailable={canReader}
            restOnReader={splitReader}
            onRestOnReader={setSplitReader}
            disabled={pending}
          />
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
              disabled={pending || splitBlocked}
              className="inline-flex items-center gap-1 rounded-md bg-gold px-4 py-2 text-sm font-medium text-navy hover:bg-gold-2 disabled:opacity-50"
            >
              <CashRegister size={14} weight="bold" />
              {pending ? t.pos.payment.submitting : t.tenders.complete}
            </button>
          </Footer>
        </form>
      ) : (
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

        {/* One tap per payment type (Eddy, 2026-12-07: "buttons instead of a dropdown"). */}
        <div className="space-y-1">
          <span className="text-sm font-medium text-foreground">{t.pos.payment.method}</span>
          <div role="radiogroup" aria-label={t.pos.payment.method} className="flex flex-wrap gap-2">
            {[
              { key: 'cash', label: t.pos.payment.methodCash },
              { key: 'card', label: t.pos.payment.methodCard },
              { key: 'check', label: t.pos.payment.methodCheck },
              ...paymentTypes.map((p) => ({ key: `type:${p.id}`, label: p.name })),
              { key: 'other', label: t.pos.payment.methodOther },
            ].map((m) => (
              <button
                key={m.key}
                type="button"
                role="radio"
                aria-checked={methodKey === m.key}
                onClick={() => {
                  // The amount on screen STAYS when the method changes (Eddy,
                  // 2026-12-10: a clerk typed $50, tapped Zelle, the amount went
                  // back to the whole balance and layaway 45 was paid in full).
                  // An amount worked out from the cash handed over is kept as
                  // typed too, since "cash received" goes away with cash.
                  if (amountTyped === null && hasReceived && Number.isFinite(amountCents)) {
                    setAmountTyped((amountCents / 100).toFixed(2))
                  }
                  setMethodKey(m.key)
                }}
                className={`min-h-11 rounded-xl border-2 px-4 text-sm font-bold transition-colors ${
                  methodKey === m.key
                    ? 'border-navy bg-navy text-white'
                    : 'border-border bg-card text-foreground hover:border-blue'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        {method === 'card' && !payType && canReader ? (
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
        {needsSlip ? <CardSlipFields value={slip} onChange={setSlip} /> : null}
        {asksRef ? (
          <label className="block space-y-1">
            <span className="text-sm font-medium text-foreground">{method === 'check' ? t.tenders.checkNumber : t.tenders.reference}</span>
            <input
              value={reference}
              maxLength={PAYMENT_REFERENCE_MAX}
              onChange={(e) => setReference(e.target.value)}
              className={`${inputCls} border-border`}
            />
          </label>
        ) : null}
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
      )}
    </Modal>
  )
}
