'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { CircleNotch, DeviceMobileSpeaker } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { formatMoney } from '@/lib/format/money'
import { READER_POLL_MS, READER_TIMEOUT_MS } from '@/lib/pos/reader'
import type { StartTicketReaderResult } from '@/lib/pos/reader-charges-server'
import {
  cancelTicketReaderAction,
  retryTicketReaderAction,
  simulateTicketReaderTapAction,
  ticketReaderStatusAction,
  type TicketReaderStatus,
} from '@/app/(staff)/pos/reader-ticket-actions'
import { CardIdNotice } from './CardIdNotice'
import { cardIdOr, isCardIdRefusal } from '@/lib/pos/card-id'

type Phase =
  | { k: 'starting' }
  | { k: 'waiting'; since: number }
  | { k: 'timeout' }
  | { k: 'declined'; message: string | null }
  | { k: 'canceling' }
  | { k: 'canceled' }
  | { k: 'paid'; last4: string | null; warning: string | null; loanEventId: string | null; groupId: string | null }
  | { k: 'not_booked'; reason: string }
  | { k: 'failed'; error: string }

const BTN = 'h-11 rounded-md border border-border bg-card px-4 text-sm font-semibold hover:bg-background'
const GOLD_BTN = 'h-11 rounded-md bg-gold px-5 text-sm font-bold text-navy transition-colors hover:bg-gold-2'

/**
 * A pawn or layaway payment on the card reader (patches/0184), shown inside
 * the payment dialog once the clerk pressed "Send to the reader". It starts
 * the charge, polls until the card is approved, declined or cancelled, and
 * never leaves a charge hanging: closing while it waits cancels it.
 * Nothing is recorded until the card is approved; then the server books the
 * payment through the ticket's normal path.
 */
export function TicketReaderPanel({
  amount,
  readerName,
  testMode,
  start,
  translateError,
  onDone,
  onBack,
  backLabel,
  registerClose,
}: {
  /** The words on the button after a cancelled / failed charge (default "Back to payment"). */
  backLabel?: string
  amount: number
  readerName: string
  testMode: boolean
  /** The ticket's own start action, with the payment's form data. */
  start: () => Promise<StartTicketReaderResult>
  /** The payment dialog's error words (its own keys, then the POS ones). */
  translateError: (code: string) => string
  /** The payment is on the ticket (loan: its event; Pay together: the visit — for the receipt). */
  onDone: (r: { loanEventId: string | null; groupId: string | null }) => void
  /** Back to the payment form (nothing was charged). */
  onBack: () => void
  /**
   * The dialog's X asks the panel first: it cancels a live charge (and says
   * no), finishes a paid one, and says yes only when nothing is in flight.
   */
  registerClose: (fn: () => boolean) => void
}) {
  const { t } = useI18n()
  const c = t.pos.card
  const [phase, setPhase] = useState<Phase>({ k: 'starting' })
  const [chargeId, setChargeId] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const started = useRef(false)

  const apply = useCallback((r: TicketReaderStatus) => {
    if (r.state === 'approved') {
      setPhase(
        r.booked
          ? { k: 'paid', last4: r.cardLast4, warning: r.error, loanEventId: r.loanEventId, groupId: r.groupId }
          : { k: 'not_booked', reason: r.error ?? 'generic' },
      )
    } else if (r.state === 'declined') setPhase({ k: 'declined', message: r.message })
    else if (r.state === 'canceled') setPhase({ k: 'canceled' })
    else if (r.state === 'error') setNote(translateError(r.error))
  }, [translateError])

  // Start once.
  useEffect(() => {
    if (started.current) return
    started.current = true
    void start().then((r) => {
      if (!r.ok) {
        setPhase({ k: 'failed', error: cardIdOr(r.error, translateError(r.error)) })
        return
      }
      setChargeId(r.chargeId)
      setPhase({ k: 'waiting', since: Date.now() })
    })
  }, [start, translateError])

  // Poll while waiting.
  useEffect(() => {
    if (phase.k !== 'waiting' || !chargeId) return
    let stop = false
    const tick = async () => {
      if (stop) return
      if (Date.now() - phase.since > READER_TIMEOUT_MS) {
        setPhase({ k: 'timeout' })
        return
      }
      const r = await ticketReaderStatusAction(chargeId).catch(() => null)
      if (!stop && r) apply(r)
    }
    const id = setInterval(tick, READER_POLL_MS)
    return () => {
      stop = true
      clearInterval(id)
    }
  }, [phase, chargeId, apply])

  const cancel = async () => {
    if (!chargeId) return
    setNote(null)
    setPhase({ k: 'canceling' })
    apply(await cancelTicketReaderAction(chargeId))
  }

  const retry = async () => {
    if (!chargeId) return
    setNote(null)
    const r = await retryTicketReaderAction(chargeId)
    if (!r.ok) setNote(translateError(r.error ?? 'generic'))
    setPhase({ k: 'waiting', since: Date.now() })
  }

  useEffect(() => {
    registerClose(() => {
      if (phase.k === 'waiting' || phase.k === 'timeout' || phase.k === 'declined') {
        void cancel()
        return false
      }
      if (phase.k === 'paid' || phase.k === 'not_booked') {
        onDone(phase.k === 'paid' ? { loanEventId: phase.loanEventId, groupId: phase.groupId } : { loanEventId: null, groupId: null })
        return false
      }
      return phase.k === 'canceled' || phase.k === 'failed'
    })
  })

  const spinning = phase.k === 'starting' || phase.k === 'waiting' || phase.k === 'canceling'
  const money = formatMoney(amount)
  const text =
    phase.k === 'starting' || phase.k === 'canceling'
      ? c.readerStarting
      : phase.k === 'waiting'
        ? c.readerWaiting.replace('{reader}', readerName)
        : phase.k === 'timeout'
          ? c.readerTimeout
          : phase.k === 'declined'
            ? phase.message
              ? c.readerDeclined.replace('{message}', phase.message)
              : c.readerDeclinedGeneric
            : phase.k === 'canceled'
              ? c.ticketReaderCanceled
              : phase.k === 'paid'
                ? (phase.last4 ? c.ticketReaderPaidCard.replace('{last4}', phase.last4) : c.ticketReaderPaid).replace('{amount}', money)
                : phase.k === 'not_booked'
                  ? c.ticketReaderNotBooked.replace('{amount}', money).replace('{reason}', translateError(phase.reason))
                  : phase.error
  const tone =
    phase.k === 'declined' || phase.k === 'not_booked' || phase.k === 'failed'
      ? 'text-danger'
      : phase.k === 'timeout'
        ? 'text-warning'
        : phase.k === 'paid'
          ? 'text-success'
          : 'text-foreground'

  // The store's ID limit for card payments (patches/0284): the notice, not a line.
  if (phase.k === 'failed' && isCardIdRefusal(phase.error)) {
    return (
      <div>
        <CardIdNotice code={phase.error} />
        <div className="mt-5 flex items-center justify-end gap-2">
          <button type="button" onClick={onBack} className={BTN}>
            {backLabel ?? c.backToPayment}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div>
      <div role="status" aria-live="polite" className={`flex items-center gap-3 rounded-xl bg-background px-4 py-4 text-sm ${tone}`}>
        {spinning ? <CircleNotch size={22} className="shrink-0 animate-spin text-blue" /> : null}
        {phase.k === 'waiting' ? <DeviceMobileSpeaker size={22} className="shrink-0 text-blue" /> : null}
        <span>{text}</span>
      </div>
      {phase.k === 'paid' && phase.warning ? (
        <p role="alert" className="mt-2 text-sm text-warning">
          {c.ticketReaderWarning.replace('{reason}', translateError(phase.warning))}
        </p>
      ) : null}
      {note ? (
        <p role="alert" className="mt-2 text-sm text-danger">
          {note}
        </p>
      ) : null}

      <div className="mt-5 flex items-center justify-end gap-2">
        {phase.k === 'waiting' || phase.k === 'timeout' || phase.k === 'declined' ? (
          <>
            {testMode && phase.k === 'waiting' && chargeId ? (
              <button
                type="button"
                onClick={() => void simulateTicketReaderTapAction(chargeId)}
                className="mr-auto h-11 rounded-md border border-info/40 px-4 text-sm font-semibold text-info hover:bg-info/5"
              >
                {c.simulateTap}
              </button>
            ) : null}
            <button type="button" onClick={() => void cancel()} className={`${BTN} text-danger`}>
              {c.cancelCharge}
            </button>
            {phase.k === 'declined' ? (
              <button type="button" autoFocus onClick={() => void retry()} className={GOLD_BTN}>
                {c.tryAgain}
              </button>
            ) : null}
            {phase.k === 'timeout' ? (
              <button type="button" autoFocus onClick={() => setPhase({ k: 'waiting', since: Date.now() })} className={GOLD_BTN}>
                {c.keepWaiting}
              </button>
            ) : null}
          </>
        ) : null}
        {phase.k === 'canceled' || phase.k === 'failed' ? (
          <button type="button" autoFocus onClick={onBack} className={`${BTN} text-foreground`}>
            {backLabel ?? c.backToPayment}
          </button>
        ) : null}
        {phase.k === 'paid' || phase.k === 'not_booked' ? (
          <button
            type="button"
            autoFocus
            onClick={() => onDone(phase.k === 'paid' ? { loanEventId: phase.loanEventId, groupId: phase.groupId } : { loanEventId: null, groupId: null })}
            className={GOLD_BTN}
          >
            {t.pos.layaway.done}
          </button>
        ) : null}
      </div>
    </div>
  )
}

