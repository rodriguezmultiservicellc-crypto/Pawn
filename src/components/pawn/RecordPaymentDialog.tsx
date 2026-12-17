'use client'

import { CardIdNotice } from '@/components/pos/CardIdNotice'
import { cardIdOr, isCardIdRefusal } from '@/lib/pos/card-id'
import { useMemo, useRef, useState, useTransition } from 'react'
import { useBodyScrollLock } from '@/components/ui/use-body-scroll-lock'
import { CalendarCheck, CashRegister, DeviceMobileSpeaker, X } from '@phosphor-icons/react'
import { TicketReaderPanel } from '@/components/pos/TicketReaderPanel'
import type { StartTicketReaderResult } from '@/lib/pos/reader-charges-server'
import { useI18n } from '@/lib/i18n/context'
import {
  MAX_EXTENSION_PERIODS,
  addDaysIso,
  daysBetween,
  extensionCostToDate,
  dueDateForAmount,
  planLoanPayment,
  type ChargeModel,
  type LoanMoneyEvent,
} from '@/lib/pawn/math'
import { moveChoices } from '@/lib/pawn/payment-choices'
import type { PaymentMethod } from '@/types/database-aliases'
import { registerErrorOrNull } from '@/lib/pos/register-errors'

/** "1,086.00" — the dictionary string carries the "$". */
const usd = (n: number): string =>
  n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

type DialogLoan = {
  principal: number
  monthlyRate: number
  minMonthlyCharge: number | null
  issueDate: string
  /** The loan's current due date — a move is counted from here. */
  dueDate: string
  /** The ticket's events, as the payoff reads them (dates and voids too). */
  events: ReadonlyArray<LoanMoneyEvent>
  /** How the shop's jurisdiction charges; its period is one move of the date. */
  charge: ChargeModel
}

/**
 * Dialog for taking a payment on a loan — which is also how a loan is
 * extended. The clerk picks how far the payment moves the due date (not at
 * all, one period, two…) and the amount collected; optionally how much of
 * it is a fee.
 *
 * Everything else is a read-only preview of `planLoanPayment`, the same
 * function the SERVER runs against the payoff it reads itself
 * (recordPaymentAction): interest first, then principal, and a due date
 * counted from the OLD due date that only moves when its interest is paid.
 */
export function RecordPaymentDialog({
  loanId,
  loan,
  today,
  payoff,
  ticketLabel,
  onClose,
  onSubmit,
  reader = null,
  testMode = false,
  onStartReader,
  onReaderPaid,
  canPrincipalFirst = false,
  startOnReaderForPayoff = false,
}: {
  loanId: string
  /** Opened from Redeem → "Card reader": the amount starts at the full
   *  payoff and the card on the reader is chosen (the payment that leaves no
   *  principal redeems the ticket — commitPayment). */
  startOnReaderForPayoff?: boolean
  /** Owner / manager (permission pawn.principal_first): may put the payment on the
   *  principal before the interest owed. The server checks again. */
  canPrincipalFirst?: boolean
  /** The shop's paired card reader, or null (patches/0184). */
  reader?: { label: string | null } | null
  testMode?: boolean
  /** Charge this payment on the reader (startPaymentOnReaderAction). */
  onStartReader?: (formData: FormData) => Promise<StartTicketReaderResult>
  /** The reader payment is on the ticket (its event, for the receipt). */
  onReaderPaid?: (eventId: string | null) => void
  /** "15551 · Avila, Berthy" — shown when the dialog opens away from the
   *  ticket page, so the clerk sees whose payment this is. */
  ticketLabel?: string
  loan: DialogLoan
  /** The shop's day — the same one the server will use. */
  today: string
  /** Current full-payoff value, for the "more than is owed" message. */
  payoff: number
  onClose: () => void
  onSubmit: (
    formData: FormData,
  ) => Promise<{ error?: string; ok?: boolean }>
}) {
  const { t } = useI18n()
  const tp = t.pawn.payment
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  const periodDays = loan.charge.periodDays
  // What each choice costs and where it leaves the due date (moveChoices,
  // shared with Pay together).
  const { startPeriods, choices } = useMemo(
    () => moveChoices(loan, today, payoff),
    [loan, today, payoff],
  )
  // A payoff moves no due date ("Do not move it"): the ticket closes.
  const [periods, setPeriods] = useState<number>(startOnReaderForPayoff ? 0 : startPeriods)
  // "Another date": the day the clerk wants the ticket due. Null = the move
  // is one of the listed periods.
  const [toDate, setToDate] = useState<string | null>(null)
  const minDate = addDaysIso(loan.dueDate, 1)
  const maxDate = addDaysIso(loan.dueDate, MAX_EXTENSION_PERIODS * periodDays)
  const dateOk = toDate != null && toDate >= minDate && toDate <= maxDate
  const dateCost = dateOk ? extensionCostToDate(loan, toDate) : null
  const [amountStr, setAmountStr] = useState<string>(
    (startOnReaderForPayoff ? payoff : choices[startPeriods - 1].cost).toFixed(2),
  )
  const [method, setMethod] = useState<PaymentMethod>(startOnReaderForPayoff ? 'card' : 'cash')
  const [notes, setNotes] = useState<string>('')
  const [principalFirst, setPrincipalFirst] = useState(false)
  const canReader = !!reader && !!onStartReader
  const [cardMode, setCardMode] = useState<'reader' | 'machine'>(canReader ? 'reader' : 'machine')
  const onReader = method === 'card' && canReader && cardMode === 'reader'
  const [readerFd, setReaderFd] = useState<FormData | null>(null)
  const closeAsk = useRef<() => boolean>(() => true)

  const amount = parseFloat(amountStr || '0') || 0
  // No fee field (Eddy, 2026-11-24: off until which fees Florida allows is
  // settled). The server still takes fees_paid; it is sent as 0.
  const fees = 0

  function pickDate(date: string) {
    setToDate(date)
    // The amount follows the date, like it follows a listed choice.
    const ok = date >= minDate && date <= maxDate
    setAmountStr(ok ? extensionCostToDate(loan, date).toFixed(2) : '')
  }

  /**
   * The amount typed. On "Another date…" the date follows it: the latest date
   * the amount fully pays (dueDateForAmount; Eddy, 2026-12-17). Not with
   * "Principal first", where the money goes on the loan, not on time.
   */
  function typeAmount(value: string) {
    setAmountStr(value)
    if (toDate == null || principalFirst) return
    const date = dueDateForAmount(loan, parseFloat(value || '0') || 0, MAX_EXTENSION_PERIODS * periodDays)
    if (date) setToDate(date)
  }

  /**
   * Leaving the amount box: the amount goes by whole days (Eddy, 2026-12-17:
   * "don't move it penny by penny but amount by day") — it is rounded DOWN to
   * what the dates it pays cost, so the customer never hands over cents that
   * buy no time.
   */
  function snapAmount() {
    if (toDate == null || principalFirst) return
    const date = dueDateForAmount(loan, parseFloat(amountStr || '0') || 0, MAX_EXTENSION_PERIODS * periodDays)
    if (!date) return
    setToDate(date)
    setAmountStr(extensionCostToDate(loan, date).toFixed(2))
  }

  function pickPeriods(next: number) {
    setToDate(null)
    setPeriods(next)
    // The amount follows the choice: the interest that move takes. "Do not
    // move it" leaves the amount to the clerk.
    setAmountStr(next > 0 ? choices[next - 1].cost.toFixed(2) : '')
  }

  // Preview only — same function the server uses, same inputs the page was
  // rendered with. The server recomputes against live data on submit.
  const preview = useMemo(
    () =>
      planLoanPayment({
        ...loan,
        today,
        periods: toDate != null ? 0 : periods,
        newDueDate: toDate,
        amount,
        fees,
        principalFirst,
      }),
    [loan, today, periods, toDate, amount, principalFirst],
  )

  function translateError(code: string, needed?: number): string {
    // The Pawn register is closed (patches/0189).
    const drawer = registerErrorOrNull(code, t)
    if (drawer) return drawer
    const known = tp.errors as Record<string, string>
    // The server sends "extension_underpaid:250.00".
    const [key, arg] = code.split(':')
    return (known[key] ?? known.generic)
      .replace('{payoff}', payoff.toFixed(2))
      .replace('{date}', loan.dueDate)
      .replace('{needed}', needed != null ? needed.toFixed(2) : (arg ?? ''))
  }

  function submit() {
    setError(null)
    const fd = new FormData()
    fd.set('loan_id', loanId)
    fd.set('amount', amountStr)
    fd.set('periods', toDate != null ? '0' : String(periods))
    if (toDate) fd.set('new_due_date', toDate)
    fd.set('payment_method', method)
    fd.set('fees_paid', '0')
    if (notes) fd.set('notes', notes)
    if (principalFirst) fd.set('principal_first', '1')
    if (onReader) {
      setReaderFd(fd)
      return
    }
    startTransition(async () => {
      const res = await onSubmit(fd)
      if (res.error) setError(cardIdOr(res.error, translateError(res.error)))
      else onClose()
    })
  }

  // The list says what the move costs. The interest actually taken can be
  // more (interest owed as of today is paid before the loan) or the move can
  // cost less (part of the payment goes toward the loan first) — say which.
  const listedCost =
    toDate != null ? (dateCost ?? 0) : periods > 0 ? choices[periods - 1].cost : 0
  const moveCostNow =
    amount > 0 && preview.ok && preview.move_days > 0 ? preview.extension_cost : null
  const moveLowered = moveCostNow != null && listedCost - moveCostNow > 0.004
  const paidToToday =
    preview.ok && moveCostNow != null && !moveLowered
      ? Math.round((preview.interest_paid - moveCostNow) * 100) / 100
      : 0

  const previewError =
    !preview.ok && preview.reason === 'bad_due_date'
      ? translateError(preview.reason)
      : amount > 0 && !preview.ok
      ? translateError(preview.reason, preview.needed)
      : null

  const INPUT =
    'block w-full rounded-xl border-2 border-border bg-background px-4 py-3 text-sm text-foreground outline-none transition-colors focus:border-blue'

  if (readerFd && onStartReader && reader) {
    const fd = readerFd
    const posErrors = t.pos.errors as Record<string, string>
    const payErrors = tp.errors as Record<string, string>
    return (
      <Modal
        title={t.pos.card.dialogTitle.replace('{total}', `$${usd(amount)}`)}
        onClose={() => {
          if (closeAsk.current()) onClose()
        }}
      >
        {ticketLabel ? (
          <p className="-mt-2 mb-3 font-mono text-sm font-semibold text-navy">{ticketLabel}</p>
        ) : null}
        <TicketReaderPanel
          amount={amount}
          readerName={reader.label ?? t.pos.card.modeReader}
          testMode={testMode}
          start={() => onStartReader(fd)}
          translateError={(code) =>
            payErrors[code.split(':')[0]] ? translateError(code) : (posErrors[code] ?? payErrors.generic)
          }
          registerClose={(fn) => {
            closeAsk.current = fn
          }}
          onBack={() => {
            closeAsk.current = () => true
            setReaderFd(null)
          }}
          onDone={(r) => {
            onClose()
            onReaderPaid?.(r.loanEventId)
          }}
        />
      </Modal>
    )
  }

  return (
    <Modal title={tp.title} onClose={onClose}>
      {ticketLabel ? (
        <p className="-mt-2 mb-3 font-mono text-sm font-semibold text-navy">
          {ticketLabel}
        </p>
      ) : null}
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
        <label className="block space-y-1">
          <span className="text-sm font-medium text-foreground">
            {tp.moveDueDate}
          </span>
          <select
            disabled={principalFirst}
            value={toDate != null ? 'date' : String(periods)}
            onChange={(e) => {
              if (e.target.value !== 'date') {
                pickPeriods(parseInt(e.target.value, 10) || 0)
                return
              }
              // Start on a period from today — "bring it up to date" — or a
              // period past the due date when that is later.
              const fromToday = addDaysIso(today, periodDays)
              pickDate(
                fromToday > loan.dueDate
                  ? fromToday
                  : addDaysIso(loan.dueDate, periodDays),
              )
            }}
            className={INPUT}
          >
            {choices.map((c) => (
              <option key={c.periods} value={c.periods}>
                {tp.moveOption
                  .replace('{days}', String(c.days))
                  .replace('{date}', c.due)
                  .replace('{cost}', usd(c.cost))}
              </option>
            ))}
            <option value="date">{tp.moveToDate}</option>
            <option value={0}>
              {tp.moveNone.replace('{date}', loan.dueDate)}
            </option>
          </select>
          {toDate != null ? (
            <span className="flex flex-wrap items-center gap-3 pt-1">
              <input
                type="date"
                aria-label={tp.newDueDate}
                value={toDate}
                min={minDate}
                max={maxDate}
                onChange={(e) => pickDate(e.target.value)}
                className={`${INPUT} max-w-[14rem]`}
              />
              {dateOk && dateCost != null ? (
                <span className="text-sm text-foreground">
                  {tp.moveToDateCost
                    .replace('{days}', String(daysBetween(loan.dueDate, toDate)))
                    .replace('{cost}', usd(dateCost))}
                </span>
              ) : null}
              <span className="w-full text-xs text-muted">{tp.moveToDateHint}</span>
            </span>
          ) : null}
          <span className="block text-xs text-muted">
            {tp.moveHelp.replace('{date}', loan.dueDate)}
          </span>
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-sm font-medium text-foreground">
              {tp.amount}
            </span>
            <input
              type="number"
              step="0.01"
              min={0}
              value={amountStr}
              onChange={(e) => typeAmount(e.target.value)}
              onBlur={snapAmount}
              className={INPUT}
            />
          </label>
          <label className="block space-y-1">
            <span className="text-sm font-medium text-foreground">
              {tp.paymentMethod}
            </span>
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value as PaymentMethod)}
              className={INPUT}
            >
              <option value="cash">{tp.methodCash}</option>
              <option value="card">{tp.methodCard}</option>
              <option value="check">{tp.methodCheck}</option>
              <option value="other">{tp.methodOther}</option>
            </select>
          </label>
        </div>

        {canPrincipalFirst ? (
          <label className="flex items-start gap-3 rounded-xl border border-warning/40 bg-warning/5 px-3 py-2">
            <input
              type="checkbox"
              checked={principalFirst}
              onChange={(e) => {
                setPrincipalFirst(e.target.checked)
                // Principal first never moves the date.
                if (e.target.checked && (periods !== 0 || toDate != null)) {
                  setToDate(null)
                  setPeriods(0)
                }
              }}
              className="mt-1 h-4 w-4 accent-navy"
            />
            <span>
              <span className="block text-sm font-semibold text-foreground">{tp.principalFirst}</span>
              <span className="block text-xs text-text-secondary">{tp.principalFirstHelp}</span>
            </span>
          </label>
        ) : null}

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

        <div className="rounded-md border border-border bg-background/40 p-3">
          <div className="mb-1 text-xs font-semibold text-foreground">
            {tp.splitTitle}
          </div>
          <p className="mb-2 text-xs text-muted">{tp.splitTooltip}</p>
          <div className="grid grid-cols-2 gap-2">
            <SplitField
              label={tp.interestPaid}
              value={preview.ok ? preview.interest_paid.toFixed(2) : '—'}
            />
            <SplitField
              label={tp.principalPaid}
              value={preview.ok ? preview.principal_paid.toFixed(2) : '—'}
            />
          </div>
          {previewError ? (
            <div className="mt-2 text-xs text-danger">{previewError}</div>
          ) : null}
          {preview.ok && preview.interest_paid < 0 ? (
            <p className="mt-2 text-xs text-foreground">
              {tp.creditApplied.replace('{credit}', usd(-preview.interest_paid))}
            </p>
          ) : null}
          {/* Why the interest is not the figure in the list above. */}
          {moveCostNow != null && paidToToday > 0 ? (
            <p className="mt-2 text-xs text-foreground">
              {tp.interestToToday
                .replace('{move}', usd(moveCostNow))
                .replace('{extra}', usd(paidToToday))}
            </p>
          ) : null}
          {moveCostNow != null && moveLowered ? (
            <p className="mt-2 text-xs text-foreground">
              {tp.paydownLowersMove
                .replace('{principal}', usd(preview.ok ? preview.principal_paid : 0))
                .replace('{cost}', usd(moveCostNow))
                .replace('{was}', usd(listedCost))}
            </p>
          ) : null}
        </div>

        {/* What the ticket looks like after this payment. */}
        {amount > 0 && preview.ok ? (
          <div className="rounded-md border border-border bg-background/40 p-3 text-sm">
            {preview.closes ? (
              <p className="font-medium text-success">{tp.closesLoan}</p>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2 text-foreground">
                  <CalendarCheck size={14} weight="bold" />
                  <span className="font-medium">{tp.dueAfter}:</span>
                  <span className="font-mono">
                    {preview.new_due_date ?? loan.dueDate}
                  </span>
                  {preview.new_due_date ? (
                    <span className="text-xs text-muted">
                      {tp.dueWas.replace('{date}', loan.dueDate)}
                    </span>
                  ) : null}
                </div>
                {(preview.new_due_date ?? loan.dueDate) < today ? (
                  <p className="mt-1 text-xs font-semibold text-danger">
                    {tp.stillPastDue}
                  </p>
                ) : null}
              </>
            )}
          </div>
        ) : null}

        <label className="block space-y-1">
          <span className="text-sm font-medium text-foreground">
            {t.pawn.new_.notes}
          </span>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className={INPUT}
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
          disabled={pending || !preview.ok || !(amount > 0)}
          onClick={submit}
          className="inline-flex items-center gap-1 rounded-md bg-gold px-4 py-2 text-sm text-navy font-medium hover:bg-gold-2 disabled:opacity-50"
        >
          {onReader ? <DeviceMobileSpeaker size={14} weight="bold" /> : <CashRegister size={14} weight="bold" />}
          {pending
            ? tp.submitting
            : onReader
              ? t.pos.card.sendToReader.replace('{total}', `$${usd(amount)}`)
              : tp.submit}
        </button>
      </Footer>
    </Modal>
  )
}

/** A figure of the split, shown read-only: the server decides it. */
function SplitField({ label, value }: { label: string; value: string }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs font-medium text-foreground">{label}</span>
      <input
        type="text"
        value={value}

        className="block w-full rounded-md border border-border bg-background/60 px-3 py-1.5 text-sm text-muted focus:outline-none focus:ring-2 focus:ring-blue/10"
      />
    </label>
  )
}

export function Modal({
  title,
  onClose,
  children,
  wide = false,
}: {
  title: string
  onClose: () => void
  children: React.ReactNode
  /** A wider, scrolling dialog (several tickets at once). */
  wide?: boolean
}) {
  // Never taller than the screen; the page behind is locked (Eddy, 2026-12-04).
  useBodyScrollLock()
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-navy/40 p-4"
      role="dialog"
      aria-modal="true"
    >
      <div
        className={`max-h-[calc(100dvh-2rem)] w-full overflow-y-auto overscroll-contain rounded-xl border border-border bg-card p-5 shadow-lg ${
          wide ? 'max-w-3xl' : 'max-w-lg'
        }`}
      >
        <header className="mb-4 flex items-center justify-between">
          <h3 className="text-base font-semibold text-foreground">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-muted hover:bg-background hover:text-foreground"
            aria-label="close"
          >
            <X size={16} weight="bold" />
          </button>
        </header>
        {children}
      </div>
    </div>
  )
}

export function Footer({ children }: { children: React.ReactNode }) {
  return <div className="mt-5 flex items-center justify-end gap-2">{children}</div>
}
