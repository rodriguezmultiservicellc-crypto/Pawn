'use client'

import { CardIdNotice } from '@/components/pos/CardIdNotice'
import { isCardIdRefusal } from '@/lib/pos/card-id'
import { useRef, useState, useTransition } from 'react'
import { TextConsentAsk } from '@/components/comms/TextConsentAsk'
import { Calendar, ShoppingBag } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { formatCalendarDate } from '@/lib/format/date'
import { todayInTimezone } from '@/lib/jurisdictions/rules'
import { fractionToPercent } from '@/lib/format/money'
import {
  applyLayawayTerm,
  initialLayawayTerm,
  type LayawayTerm,
} from '@/lib/pos/layaway-terms'
import type { LayawayScheduleKind, PaymentMethod } from '@/types/database-aliases'
import { Modal, Footer } from './Modal'
import { CashReceivedBox, cashReceivedOk } from './CashReceivedBox'
import { moneyCents } from '@/lib/pos/cash-change'
import { EnvelopeNumberAsk } from '@/components/envelope/EnvelopeNumberAsk'
import { CardSlipFields, EMPTY_SLIP, slipComplete, type CardSlip } from './CardSlipFields'
import { TenderSplitPanel, tendersJson, tendersReady, type TenderRow } from './TenderSplitPanel'
import { PAYMENT_REFERENCE_MAX, type PaymentType } from '@/lib/pos/payment-types'
import { TicketReaderPanel } from './TicketReaderPanel'
import type { StartTicketReaderResult } from '@/lib/pos/reader-charges-server'

export type LayawayScheduleSubmit = {
  schedule_kind: LayawayScheduleKind
  down_payment: string
  down_payment_method: PaymentMethod
  first_payment_due: string
  final_due_date: string
  cancellation_fee_pct: string
  /** The saved terms the clerk picked; null when typed by hand ("Custom"). */
  layaway_term_id: string | null
  /** The envelope number (patches/0181, 0188); never empty — the popup asks. */
  tracking_number: string
  /** The down payment as tenders (a payment type, the card machine's slip,
   *  or Split — patches/0196-0197); null = the plain method above. */
  down_tenders: string | null
  /** The card reader takes the down payment — all of it, or what the
   *  down_tenders leave (Split, "rest on the card reader"). */
  down_on_reader: boolean
}

/** What opening the layaway answered. `reader` = the layaway is written and
 *  this much is to be charged on the reader now. */
export type LayawayOpenResult = {
  error?: string
  ok?: boolean
  reader?: { layawayId: string; amount: number; redirectTo: string }
}

const CUSTOM = 'custom'

const fieldCls =
  'block w-full rounded-xl border-2 border-border bg-background px-4 py-3 text-sm text-foreground outline-none transition-colors focus:border-blue'
const labelCls = 'text-sm font-medium text-foreground'

/**
 * Opens a layaway for the cart. The shop's saved terms (Settings → Layaway
 * terms) fill the schedule, dates, fee and minimum down payment; the default
 * one is picked when the dialog opens. "Custom" shows every field for the
 * clerk to type, as before.
 */
export function LayawayScheduleDialog({
  customerId,
  total,
  terms,
  canEditTerms,
  timezone,
  onClose,
  onSubmit,
  paymentTypes = [],
  allowTenders = false,
  reader = null,
  testMode = false,
  onStartReader,
  onLayawayOpened,
}: {
  /** The shop's paired card reader (New sale), or null: no reader offered. */
  reader?: { label: string | null } | null
  testMode?: boolean
  /** Charge on the reader a payment on the layaway just opened
   *  (startLayawayPaymentOnReaderAction, rule 55). */
  onStartReader?: (formData: FormData) => Promise<StartTicketReaderResult>
  /** Go to the layaway once the reader is done (approved or not). */
  onLayawayOpened?: (url: string) => void
  /** The shop's active payment types (patches/0196). */
  paymentTypes?: PaymentType[]
  /** The caller books down_tenders (New sale 0197, Live sale 0198). Off: the
   *  plain single method only — no types, no Split, no slip. */
  allowTenders?: boolean
  /** The layaway's customer: asked whether they agree to texts (patches/0142). */
  customerId: string | null
  total: number
  /** Active saved terms, in list order. Empty = the shop has none yet. */
  terms: LayawayTerm[]
  canEditTerms: boolean
  /** The shop's timezone — due dates count from the shop's "today". */
  timezone: string
  onClose: () => void
  onSubmit: (payload: LayawayScheduleSubmit) => Promise<LayawayOpenResult>
}) {
  const { t, lang } = useI18n()
  const lt = t.layawayTerms.dialog
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  // The dialog mounts on a click, so reading the clock here is safe.
  const [today] = useState(() => todayInTimezone(timezone))
  const applied = (term: LayawayTerm) => applyLayawayTerm(term, total, today)

  const [choice, setChoice] = useState<string>(() => initialLayawayTerm(terms)?.id ?? CUSTOM)
  const [scheduleKind, setScheduleKind] =
    useState<LayawayScheduleKind>('weekly')
  const [downPayment, setDownPayment] = useState<string>(() => {
    const first = initialLayawayTerm(terms)
    return first ? applied(first).down_payment_min.toFixed(2) : '0'
  })
  // 'cash' | 'card' | 'check' | 'other' | 'type:<id>' | 'split'
  const [downKey, setDownKey] = useState<string>('cash')
  const isSplit = allowTenders && downKey === 'split'
  const downTypeId = allowTenders && downKey.startsWith('type:') ? downKey.slice(5) : null
  const downType = downTypeId ? (paymentTypes.find((p) => p.id === downTypeId) ?? null) : null
  const downPaymentMethod: PaymentMethod = isSplit ? 'cash' : downType ? downType.base : (downKey as PaymentMethod)
  const [reference, setReference] = useState('')
  const [slip, setSlip] = useState<CardSlip>(EMPTY_SLIP)
  const [splitRows, setSplitRows] = useState<TenderRow[]>([])
  const [firstPaymentDue, setFirstPaymentDue] = useState<string>('')
  const [finalDueDate, setFinalDueDate] = useState<string>('')
  const [cancellationFeePct, setCancellationFeePct] = useState<string>('0.10')
  const [trackingNumber, setTrackingNumber] = useState('')
  const [askEnvelope, setAskEnvelope] = useState(false)
  // Cash handed over for the down payment; blank = exact (lib/pos/cash-change).
  const [received, setReceived] = useState('')
  // The card reader (New sale only): the down payment's card, or Split's rest.
  const canReader = allowTenders && !!reader && !!onStartReader && !!onLayawayOpened
  const [cardMode, setCardMode] = useState<'reader' | 'machine'>(canReader ? 'reader' : 'machine')
  const [splitReader, setSplitReader] = useState(false)
  // The layaway is written; its down payment is on the reader now.
  const [readerRun, setReaderRun] = useState<{ layawayId: string; amount: number; redirectTo: string } | null>(null)
  const closeAsk = useRef<() => boolean>(() => true)

  // What "Open layaway" will collect now — shown on the button itself, read
  // from the same value that is sent, so the clerk sees the exact amount.
  const downNow = Number.parseFloat(downPayment || '0')
  const picked = terms.find((term) => term.id === choice) ?? null
  const plan = picked ? applied(picked) : null
  const downCents = moneyCents(downPayment || '0')
  const cashDown = downPaymentMethod === 'cash' && !isSplit && !downType && Number.isFinite(downCents) && downCents > 0
  const cashBad = cashDown && !cashReceivedOk(received, downCents)
  const plainCard = allowTenders && downPaymentMethod === 'card' && !downType && !isSplit
  const cardOnReader = plainCard && canReader && cardMode === 'reader'
  // The card machine's slip, a payment type or Split: sent as tenders.
  const machineCard = plainCard && !cardOnReader
  const asksRef = !isSplit && (downPaymentMethod === 'check' || downType?.askReference === true)
  const viaTenders = isSplit || !!downType || machineCard
  const hasDown = Number.isFinite(downCents) && downCents > 0
  const splitOnReader = isSplit && canReader && splitReader
  const downOnReader = hasDown && (cardOnReader || splitOnReader)
  const tendersBad =
    hasDown && ((machineCard && !slipComplete(slip)) || (isSplit && !tendersReady(downCents / 100, splitRows, splitOnReader)))
  const downTenders = (): string | null => {
    if (!hasDown || !viaTenders) return null
    if (isSplit) return tendersJson(splitRows)
    return JSON.stringify([
      {
        method: downPaymentMethod,
        amount: (downCents / 100).toFixed(2),
        type_id: downTypeId,
        reference: asksRef ? reference.trim() || null : null,
        ...(machineCard ? { last4: slip.last4, brand: slip.brand, auth_code: slip.auth_code || null } : {}),
      },
    ])
  }

  function pick(id: string) {
    setError(null)
    setChoice(id)
    const term = terms.find((x) => x.id === id)
    // Picking saved terms sets the down payment to what they ask for; going
    // to Custom keeps whatever is typed.
    if (term) setDownPayment(applied(term).down_payment_min.toFixed(2))
  }

  function submit() {
    setError(null)
    if (plan && picked) {
      if (!Number.isFinite(downNow) || downNow + 0.005 < plan.down_payment_min) {
        setError(lt.downPaymentTooLow.replace('{amount}', fmtMoney(plan.down_payment_min)))
        return
      }
    }
    // No envelope number yet: the popup asks for one, or generates one
    // (patches/0188); it then opens the layaway with it.
    if (trackingNumber.trim() === '') {
      setAskEnvelope(true)
      return
    }
    open(trackingNumber.trim())
  }

  function open(envelope: string) {
    startTransition(async () => {
      const res = await onSubmit(
        plan && picked
          ? {
              schedule_kind: plan.schedule_kind,
              down_payment: downPayment,
              down_payment_method: downPaymentMethod,
              first_payment_due: plan.first_payment_due,
              final_due_date: plan.final_due_date,
              cancellation_fee_pct: String(plan.cancellation_fee_pct),
              layaway_term_id: picked.id,
              tracking_number: envelope,
              down_tenders: downTenders(),
              down_on_reader: downOnReader,
            }
          : {
              schedule_kind: scheduleKind,
              down_payment: downPayment,
              down_payment_method: downPaymentMethod,
              first_payment_due: firstPaymentDue,
              final_due_date: finalDueDate,
              cancellation_fee_pct: cancellationFeePct,
              layaway_term_id: null,
              tracking_number: envelope,
              down_tenders: downTenders(),
              down_on_reader: downOnReader,
            },
      )
      if (res.error) setError(res.error)
      else if (res.reader) setReaderRun(res.reader)
      else onClose()
    })
  }

  // The layaway is open; its down payment (or what the other tenders left) is
  // on the reader. Whatever the card does, the clerk ends on the layaway page:
  // the layaway exists, and a declined card is taken again there.
  if (readerRun && reader && onStartReader && onLayawayOpened) {
    const run = readerRun
    const leave = () => {
      onClose()
      onLayawayOpened(run.redirectTo)
    }
    const errors = t.pos.errors as Record<string, string>
    return (
      <Modal
        title={t.pos.card.dialogTitle.replace('{total}', fmtMoney(run.amount))}
        onClose={() => {
          if (closeAsk.current()) leave()
        }}
      >
        <p className="mb-3 text-sm text-muted">{lt.readerDownHint}</p>
        <TicketReaderPanel
          amount={run.amount}
          readerName={reader.label ?? t.pos.card.modeReader}
          testMode={testMode}
          start={() => {
            const fd = new FormData()
            fd.set('layaway_id', run.layawayId)
            fd.set('amount', run.amount.toFixed(2))
            fd.set('payment_method', 'card')
            return onStartReader(fd)
          }}
          translateError={(code) => errors[code] ?? errors.generic}
          registerClose={(fn) => {
            closeAsk.current = fn
          }}
          backLabel={lt.openLayaway}
          onBack={leave}
          onDone={leave}
        />
      </Modal>
    )
  }

  const scheduleLabel: Record<LayawayScheduleKind, string> = {
    weekly: t.pos.layaway.scheduleWeekly,
    biweekly: t.pos.layaway.scheduleBiweekly,
    monthly: t.pos.layaway.scheduleMonthly,
    custom: t.pos.layaway.scheduleCustom,
  }

  const editTermsLink = canEditTerms ? (
    // New tab: leaving this page would empty the cart.
    <a
      href="/settings/layaway-terms"
      target="_blank"
      rel="noopener"
      className="text-xs font-medium text-blue hover:text-blue-2"
    >
      {lt.manage}
    </a>
  ) : null

  return (
    <Modal title={t.pos.layaway.new} onClose={onClose} size="lg">
      {error && isCardIdRefusal(error) ? (
        <div className="mb-3">
          <CardIdNotice code={error} />
        </div>
      ) : error ? (
        <div
          role="alert"
          className="mb-3 rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger"
        >
          {error}
        </div>
      ) : null}

      <div className="space-y-4">
        <TextConsentAsk customerId={customerId} />
        <div className="rounded-md border border-border bg-background/40 p-3 text-sm text-foreground">
          <div className="flex items-center gap-2">
            <ShoppingBag size={14} weight="bold" />
            <span className="font-medium">{t.pos.sale.total}:</span>
            <span className="font-mono">{fmtMoney(total)}</span>
          </div>
          <p className="mt-1 text-xs text-muted">
            {t.pos.layaway.itemsHeldHelp}
          </p>
        </div>

        {terms.length > 0 ? (
          <label className="block space-y-1">
            <span className="flex items-center justify-between gap-3">
              <span className={labelCls}>{lt.terms}</span>
              {editTermsLink}
            </span>
            <select
              value={choice}
              onChange={(e) => pick(e.target.value)}
              className={fieldCls}
            >
              {terms.map((term) => (
                <option key={term.id} value={term.id}>
                  {term.is_default ? lt.defaultMark.replace('{name}', term.name) : term.name}
                </option>
              ))}
              <option value={CUSTOM}>{lt.custom}</option>
            </select>
          </label>
        ) : canEditTerms ? (
          <p className="text-xs text-muted">
            {lt.noTermsHint} {editTermsLink}
          </p>
        ) : null}

        {plan ? (
          <dl className="grid grid-cols-2 gap-x-3 gap-y-3 rounded-md border border-border bg-background/40 p-3 text-sm">
            <div>
              <dt className="text-xs text-muted">{t.pos.layaway.schedule}</dt>
              <dd className="font-medium text-foreground">{scheduleLabel[plan.schedule_kind]}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">{lt.cancellationFee}</dt>
              <dd className="font-mono font-medium text-foreground">
                {fractionToPercent(plan.cancellation_fee_pct)}%
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted">{t.pos.layaway.firstPaymentDue}</dt>
              <dd className="font-medium text-foreground">
                {formatCalendarDate(plan.first_payment_due, lang)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted">{t.pos.layaway.finalDue}</dt>
              <dd className="font-medium text-foreground">
                {formatCalendarDate(plan.final_due_date, lang)}
              </dd>
            </div>
          </dl>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className={labelCls}>{t.pos.layaway.schedule}</span>
                <select
                  value={scheduleKind}
                  onChange={(e) =>
                    setScheduleKind(e.target.value as LayawayScheduleKind)
                  }
                  className={fieldCls}
                >
                  <option value="weekly">{t.pos.layaway.scheduleWeekly}</option>
                  <option value="biweekly">
                    {t.pos.layaway.scheduleBiweekly}
                  </option>
                  <option value="monthly">{t.pos.layaway.scheduleMonthly}</option>
                  <option value="custom">{t.pos.layaway.scheduleCustom}</option>
                </select>
              </label>
              <label className="block space-y-1">
                <span className={labelCls}>
                  {t.pos.layaway.cancellationFeePct}
                </span>
                <input
                  type="number"
                  step="0.0001"
                  min={0}
                  max={1}
                  value={cancellationFeePct}
                  onChange={(e) => setCancellationFeePct(e.target.value)}
                  className={fieldCls}
                />
                <span className="block text-xs text-muted">
                  {t.pos.layaway.cancellationFeeHelp}
                </span>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className={labelCls}>
                  {t.pos.layaway.firstPaymentDue}
                </span>
                <input
                  type="date"
                  value={firstPaymentDue}
                  onChange={(e) => setFirstPaymentDue(e.target.value)}
                  className={fieldCls}
                />
              </label>
              <label className="block space-y-1">
                <span className={labelCls}>{t.pos.layaway.finalDue}</span>
                <input
                  type="date"
                  value={finalDueDate}
                  onChange={(e) => setFinalDueDate(e.target.value)}
                  className={fieldCls}
                />
              </label>
            </div>
          </>
        )}

        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className={labelCls}>{t.pos.layaway.downPayment}</span>
            <input
              type="number"
              step="0.01"
              min={plan ? plan.down_payment_min : 0}
              value={downPayment}
              onChange={(e) => setDownPayment(e.target.value)}
              className={fieldCls}
            />
            {plan && plan.down_payment_min > 0 ? (
              <span className="block text-xs text-muted">
                {lt.downPaymentMin.replace('{amount}', fmtMoney(plan.down_payment_min))}
              </span>
            ) : null}
          </label>
          <label className="block space-y-1">
            <span className={labelCls}>
              {t.pos.layaway.downPaymentMethod}
            </span>
            <select
              value={downKey}
              onChange={(e) => setDownKey(e.target.value)}
              className={fieldCls}
            >
              <option value="cash">{t.pos.payment.methodCash}</option>
              <option value="card">{t.pos.payment.methodCard}</option>
              <option value="check">{t.pos.payment.methodCheck}</option>
              {allowTenders
                ? paymentTypes.map((p) => (
                    <option key={p.id} value={`type:${p.id}`}>
                      {p.name}
                    </option>
                  ))
                : null}
              <option value="other">{t.pos.payment.methodOther}</option>
              {allowTenders ? <option value="split">{t.tenders.splitMode}</option> : null}
            </select>
          </label>
        </div>
        {plainCard && canReader && hasDown ? (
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
        {cashDown ? (
          <CashReceivedBox received={received} onChange={setReceived} paymentCents={downCents} />
        ) : null}
        {machineCard && hasDown ? <CardSlipFields value={slip} onChange={setSlip} /> : null}
        {asksRef && hasDown ? (
          <label className="block space-y-1">
            <span className={labelCls}>{downPaymentMethod === 'check' ? t.tenders.checkNumber : t.tenders.reference}</span>
            <input
              value={reference}
              maxLength={PAYMENT_REFERENCE_MAX}
              onChange={(e) => setReference(e.target.value)}
              className={fieldCls}
            />
          </label>
        ) : null}
        {isSplit && hasDown ? (
          <TenderSplitPanel
            due={downCents / 100}
            types={paymentTypes}
            rows={splitRows}
            onChange={setSplitRows}
            readerAvailable={canReader}
            restOnReader={splitOnReader}
            onRestOnReader={setSplitReader}
            disabled={pending}
          />
        ) : null}

        <label className="block space-y-1">
          <span className={labelCls}>{t.envelope.label}</span>
          <input
            type="text"
            maxLength={40}
            value={trackingNumber}
            onChange={(e) => setTrackingNumber(e.target.value)}
            className={`${fieldCls} font-mono`}
          />
          <span className="block text-xs text-muted">{t.envelope.hint}</span>
        </label>
      </div>

      {askEnvelope ? (
        <EnvelopeNumberAsk
          kind="layaway"
          confirmLabel={
            Number.isFinite(downNow) && downNow > 0
              ? lt.submitWithDown.replace('{amount}', fmtMoney(downNow))
              : lt.submitNoDown
          }
          onCancel={() => setAskEnvelope(false)}
          onConfirm={(n) => {
            setAskEnvelope(false)
            setTrackingNumber(n)
            open(n)
          }}
        />
      ) : null}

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
          disabled={pending || cashBad || tendersBad}
          onClick={submit}
          className="inline-flex items-center gap-1 rounded-md bg-gold px-4 py-2 text-sm font-medium text-navy hover:bg-gold-2 disabled:opacity-50"
        >
          <Calendar size={14} weight="bold" />
          {pending
            ? t.pos.layaway.submitCreating
            : Number.isFinite(downNow) && downNow > 0
              ? lt.submitWithDown.replace('{amount}', fmtMoney(downNow))
              : lt.submitNoDown}
        </button>
      </Footer>
    </Modal>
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
