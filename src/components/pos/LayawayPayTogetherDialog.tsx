'use client'

import { CardIdNotice } from '@/components/pos/CardIdNotice'
import { cardIdOr, isCardIdRefusal } from '@/lib/pos/card-id'
import { useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { CashRegister, CheckCircle, Printer } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import type { PaymentMethod } from '@/types/database-aliases'
import {
  payLayawaysTogetherAction,
  startPayTogetherOnReaderAction,
  type PayTogetherResult,
} from '@/app/(staff)/pos/layaways/actions'
import { TicketReaderPanel } from './TicketReaderPanel'
import { Modal, Footer } from './Modal'
import { ReceiptFormatDialog } from './PrintReceiptDialog'
import { CashReceivedBox, cashReceivedOk } from './CashReceivedBox'
import { cashChange, moneyCents } from '@/lib/pos/cash-change'
import { CardSlipFields, EMPTY_SLIP, slipComplete, type CardSlip } from './CardSlipFields'
import { TenderSplitPanel, tendersJson, tendersReady, type TenderRow } from './TenderSplitPanel'
import { PAYMENT_REFERENCE_MAX, type PaymentType } from '@/lib/pos/payment-types'

export type PayTogetherLayaway = {
  id: string
  layaway_number: string
  balance_remaining: number
}

const money = (v: number) => v.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 })

/** Whole cents of a typed amount; NaN when it is not a money amount. */
function cents(s: string): number {
  if (!/^\d*(\.\d{0,2})?$/.test(s.trim()) || s.trim() === '' || s.trim() === '.') return NaN
  return Math.round(Number(s) * 100)
}

/**
 * Layaways → select several of one customer → Pay selected. One tender, an
 * amount per layaway (blank = not paid this time), recorded in one
 * transaction by payLayawaysTogetherAction (patches/0163). Card: on the shop's
 * reader as ONE charge for the visit (patches/0185 — booked only once the
 * card is approved), or recorded from the card machine.
 * The shop's payment types (Zelle…), the card machine's slip and Split
 * (several tenders, the reader last) go through layaway_add_payments_tenders
 * (patches/0197): the tenders are spread over the layaways, one receipt.
 */
export function LayawayPayTogetherDialog({
  customerId,
  customerName,
  layaways,
  onClose,
  onPaid,
  reader = null,
  testMode = false,
  paymentTypes = [],
}: {
  /** The shop's active payment types (patches/0196). */
  paymentTypes?: PaymentType[]
  /** The shop's paired card reader, or null. */
  reader?: { label: string | null } | null
  testMode?: boolean
  customerId: string
  customerName: string
  layaways: PayTogetherLayaway[]
  onClose: () => void
  onPaid: () => void
}) {
  const { t } = useI18n()
  const tl = t.pos.layaway
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [amounts, setAmounts] = useState<Record<string, string>>({})
  // 'cash' | 'card' | 'check' | 'other' | 'type:<id>' | 'split'
  const [methodKey, setMethodKey] = useState<string>('cash')
  const isSplit = methodKey === 'split'
  const typeId = methodKey.startsWith('type:') ? methodKey.slice(5) : null
  const payType = typeId ? (paymentTypes.find((p) => p.id === typeId) ?? null) : null
  const method: PaymentMethod = isSplit ? 'cash' : payType ? payType.base : (methodKey as PaymentMethod)
  const [reference, setReference] = useState('')
  const [slip, setSlip] = useState<CardSlip>(EMPTY_SLIP)
  const [splitRows, setSplitRows] = useState<TenderRow[]>([])
  const [splitReader, setSplitReader] = useState(false)
  // Split + reader: the visit's rest on the card reader, after the tenders.
  const [readerRest, setReaderRest] = useState<Array<{ layaway_id: string; amount: number }> | null>(null)
  const [notes, setNotes] = useState('')
  // Cash handed over for the whole visit; blank = exact (lib/pos/cash-change).
  const [received, setReceived] = useState('')
  const [changeCents, setChangeCents] = useState(0)
  const [result, setResult] = useState<Extract<PayTogetherResult, { ok: true }> | null>(null)
  // The combined receipt (one for the whole visit), offered the moment it is paid.
  const [printing, setPrinting] = useState(false)
  const [cardMode, setCardMode] = useState<'reader' | 'machine'>(reader ? 'reader' : 'machine')
  const [onReaderNow, setOnReaderNow] = useState(false)
  const [readerPaid, setReaderPaid] = useState<{ groupId: string; n: number; total: number } | null>(null)
  const closeAsk = useRef<() => boolean>(() => true)

  const lines = layaways.map((l) => {
    const raw = amounts[l.id] ?? ''
    const c = raw.trim() === '' ? 0 : cents(raw)
    const max = Math.round(l.balance_remaining * 100)
    return { l, raw, c, bad: Number.isNaN(c) || c > max }
  })
  const totalCents = lines.reduce((s, x) => s + (Number.isNaN(x.c) ? 0 : x.c), 0)
  const anyBad = lines.some((x) => x.bad)
  const toPay = lines.filter((x) => !x.bad && x.c > 0)
  const cashBad = method === 'cash' && !isSplit && !payType && !cashReceivedOk(received, totalCents)
  const useReader = method === 'card' && !payType && !isSplit && !!reader && cardMode === 'reader'
  // The card machine: its slip, booked as a tender so the close counts it.
  const machineCard = method === 'card' && !payType && !isSplit && !useReader
  const asksRef = !isSplit && (method === 'check' || payType?.askReference === true)
  const viaTenders = isSplit || !!payType || machineCard
  const splitBad = isSplit && !tendersReady(totalCents / 100, splitRows, splitReader)
  const slipBad = machineCard && !slipComplete(slip)
  const errs = t.pos.errors as Record<string, string>
  const readerInput = () => ({
    customer_id: customerId,
    payment_method: 'card' as const,
    notes: notes.trim() || null,
    lines: readerRest ?? toPay.map((x) => ({ layaway_id: x.l.id, amount: x.c / 100 })),
  })

  function submit() {
    setError(null)
    if (useReader || (isSplit && splitReader && splitRows.length === 0)) {
      setOnReaderNow(true)
      return
    }
    // Tenders: the split rows, or one tender (a payment type / the card machine).
    const tenders = isSplit
      ? tendersJson(splitRows)
      : viaTenders
        ? JSON.stringify([
            {
              method,
              amount: (totalCents / 100).toFixed(2),
              type_id: typeId,
              reference: asksRef ? reference.trim() || null : null,
              ...(method === 'card' ? { last4: slip.last4, brand: slip.brand, auth_code: slip.auth_code || null } : {}),
            },
          ])
        : null
    startTransition(async () => {
      const res = await payLayawaysTogetherAction(
        {
          customer_id: customerId,
          payment_method: (viaTenders ? 'cash' : method) as 'cash' | 'card' | 'check' | 'other',
          notes: notes.trim() || null,
          lines: toPay.map((x) => ({ layaway_id: x.l.id, amount: x.c / 100 })),
        },
        tenders ? { tenders, restOnReader: isSplit && splitReader } : undefined,
      )
      if (!res.ok) {
        const errs = t.pos.errors as Record<string, string>
        setError(cardIdOr(res.error, errs[res.error] ?? errs.generic ?? res.error))
        return
      }
      setResult(res)
      // Split with the reader: the rest of each layaway goes on the reader now.
      if (res.rest && res.rest.length > 0) {
        setReaderRest(res.rest)
        setOnReaderNow(true)
        onPaid()
        return
      }
      const change = viaTenders
        ? Math.round((res.change ?? 0) * 100)
        : method === 'cash' && received.trim() !== ''
          ? cashChange(moneyCents(received), totalCents).changeCents
          : 0
      setChangeCents(change)
      // With change to hand back, show it first; the receipt is one click away.
      setPrinting(change === 0)
      onPaid()
    })
  }

  // The combined receipt of a visit paid on the reader. A split visit has
  // two (the tenders' and the reader's): the reader's first, then the other.
  if (readerPaid) {
    return (
      <ReceiptFormatDialog
        body={tl.combinedReceiptBody.replace('{n}', String(readerPaid.n)).replace('{total}', money(readerPaid.total))}
        urlFor={(format) => `/api/print/layaway-payments/${readerPaid.groupId}?format=${format}`}
        onClose={() => {
          if (result && readerRest) {
            setReaderPaid(null)
            setReaderRest(null)
            setOnReaderNow(false)
            setPrinting(true)
            return
          }
          onClose()
        }}
      />
    )
  }

  if (onReaderNow && reader) {
    const input = readerInput()
    const readerTotal = Math.round(input.lines.reduce((s, l) => s + l.amount, 0) * 100)
    return (
      <Modal
        title={t.pos.card.dialogTitle.replace('{total}', money(readerTotal / 100))}
        onClose={() => {
          if (closeAsk.current()) onClose()
        }}
        size="lg"
      >
        <TicketReaderPanel
          amount={readerTotal / 100}
          readerName={reader.label ?? t.pos.card.modeReader}
          testMode={testMode}
          start={() => startPayTogetherOnReaderAction(input)}
          translateError={(code) => errs[code] ?? errs.generic}
          registerClose={(fn) => {
            closeAsk.current = fn
          }}
          onBack={() => {
            closeAsk.current = () => true
            setOnReaderNow(false)
            // The tenders are already booked: show what they paid.
            if (readerRest) setReaderRest(null)
          }}
          onDone={(r) => {
            onPaid()
            if (r.groupId) setReaderPaid({ groupId: r.groupId, n: input.lines.length, total: readerTotal / 100 })
            else onClose()
          }}
        />
      </Modal>
    )
  }

  if (result) {
    const paidTotal = result.payments.reduce((s, p) => s + Math.round(p.amount * 100), 0) / 100
    if (printing) {
      return (
        <ReceiptFormatDialog
          body={tl.combinedReceiptBody.replace('{n}', String(result.payments.length)).replace('{total}', money(paidTotal))}
          urlFor={(format) => `/api/print/layaway-payments/${result.groupId}?format=${format}`}
          onClose={() => setPrinting(false)}
        />
      )
    }
    return (
      <Modal title={tl.payTogetherDone} onClose={onClose} size="lg">
        {changeCents > 0 ? (
          <div className="mb-4 rounded-xl border-2 border-gold bg-gold/10 px-4 py-4 text-center">
            <div className="text-sm font-semibold text-foreground">{tl.giveChange}</div>
            <div className="mt-1 font-mono text-4xl font-bold text-foreground">{money(changeCents / 100)}</div>
            <div className="mt-1 text-sm text-text-secondary">
              {tl.changeSummary.replace('{received}', money(moneyCents(received) / 100)).replace('{paid}', money(paidTotal))}
            </div>
          </div>
        ) : null}
        <ul className="space-y-2">
          {result.payments.map((p) => {
            const l = layaways.find((x) => x.id === p.layawayId)
            return (
              <li key={p.layawayId} className="flex items-center justify-between gap-3 rounded-xl border border-border px-3 py-2 text-sm">
                <span className="font-mono text-foreground">{l?.layaway_number}</span>
                <span className="flex-1 text-muted">
                  {tl.payTogetherLine.replace('{amount}', money(p.amount)).replace('{balance}', money(p.balance))}
                  {p.completed ? (
                    <span className="ml-2 inline-flex items-center gap-1 text-success">
                      <CheckCircle size={14} weight="fill" />
                      {tl.paidOff}
                    </span>
                  ) : null}
                </span>
                <Link href={`/pos/layaways/${p.layawayId}`} className="text-blue hover:underline">
                  {tl.openLayaway}
                </Link>
              </li>
            )
          })}
        </ul>
        <Footer>
          <button
            type="button"
            onClick={() => setPrinting(true)}
            className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-4 py-2 text-sm text-foreground hover:bg-background"
          >
            <Printer size={14} weight="bold" />
            {tl.printReceipt}
          </button>
          <button type="button" onClick={onClose} className="rounded-md bg-gold px-4 py-2 text-sm font-medium text-navy hover:bg-gold-2">
            {tl.done}
          </button>
        </Footer>
      </Modal>
    )
  }

  return (
    <Modal title={tl.payTogetherTitle.replace('{name}', customerName)} onClose={onClose} size="lg">
      <p className="mb-3 text-sm text-muted">{tl.payTogetherHelp}</p>
      {error && isCardIdRefusal(error) ? (
        <div className="mb-3">
          <CardIdNotice code={error} />
        </div>
      ) : error ? (
        <div role="alert" className="mb-3 rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">
          {error}
        </div>
      ) : null}
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted">
            <th className="py-2">{tl.layawayNumber}</th>
            <th className="py-2 text-right">{tl.balanceRemaining}</th>
            <th className="py-2 pl-3">{tl.amountToPay}</th>
          </tr>
        </thead>
        <tbody>
          {lines.map(({ l, raw, bad }) => (
            <tr key={l.id} className="border-b border-border/60">
              <td className="py-2 font-mono text-foreground">{l.layaway_number}</td>
              <td className="py-2 text-right font-mono text-foreground">{money(l.balance_remaining)}</td>
              <td className="py-2 pl-3">
                <div className="flex items-center gap-2">
                  <input
                    inputMode="decimal"
                    value={raw}
                    placeholder="0.00"
                    aria-invalid={bad}
                    onChange={(e) => setAmounts((a) => ({ ...a, [l.id]: e.target.value.replace(/[^\d.]/g, '') }))}
                    className={`block w-32 rounded-xl border-2 bg-background px-3 py-2 text-right font-mono text-sm text-foreground outline-none focus:border-blue ${bad ? 'border-danger' : 'border-border'}`}
                  />
                  <button
                    type="button"
                    onClick={() => setAmounts((a) => ({ ...a, [l.id]: l.balance_remaining.toFixed(2) }))}
                    className="rounded-md border border-border px-2 py-1 text-xs text-foreground hover:bg-background"
                  >
                    {tl.payFull}
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-4 grid grid-cols-2 gap-3">
        <label className="block space-y-1">
          <span className="text-sm font-medium text-foreground">{t.pos.payment.method}</span>
          <select
            value={methodKey}
            onChange={(e) => setMethodKey(e.target.value)}
            className="block w-full rounded-xl border-2 border-border bg-background px-4 py-3 text-sm text-foreground outline-none transition-colors focus:border-blue"
          >
            <option value="cash">{t.pos.payment.methodCash}</option>
            <option value="card">{t.pos.payment.methodCard}</option>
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
        <div className="rounded-xl border border-border bg-background/50 px-4 py-2">
          <div className="text-xs text-muted">{tl.payTotal}</div>
          <div className="font-mono text-xl font-bold text-foreground">{money(totalCents / 100)}</div>
        </div>
      </div>
      {method === 'card' && !payType && !isSplit && reader ? (
        <div role="radiogroup" aria-label={t.pos.card.modeReader} className="mt-3 inline-flex overflow-hidden rounded-md border border-foreground">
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
      {method === 'cash' && !isSplit && !payType ? (
        <div className="mt-3">
          <CashReceivedBox received={received} onChange={setReceived} paymentCents={totalCents} />
        </div>
      ) : null}
      {machineCard ? (
        <div className="mt-3">
          <CardSlipFields value={slip} onChange={setSlip} />
        </div>
      ) : null}
      {asksRef ? (
        <label className="mt-3 block space-y-1">
          <span className="text-sm font-medium text-foreground">{method === 'check' ? t.tenders.checkNumber : t.tenders.reference}</span>
          <input
            value={reference}
            maxLength={PAYMENT_REFERENCE_MAX}
            onChange={(e) => setReference(e.target.value)}
            className="block w-full rounded-xl border-2 border-border bg-background px-4 py-3 text-sm text-foreground outline-none focus:border-blue"
          />
        </label>
      ) : null}
      {isSplit && totalCents > 0 ? (
        <div className="mt-3">
          <TenderSplitPanel
            due={totalCents / 100}
            types={paymentTypes}
            rows={splitRows}
            onChange={setSplitRows}
            readerAvailable={!!reader}
            restOnReader={splitReader}
            onRestOnReader={setSplitReader}
            disabled={pending}
          />
        </div>
      ) : null}
      <label className="mt-3 block space-y-1">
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
          className="rounded-md border border-border bg-card px-4 py-2 text-sm text-foreground hover:bg-background"
        >
          {t.common.cancel}
        </button>
        <button
          type="button"
          disabled={pending || anyBad || cashBad || splitBad || slipBad || toPay.length === 0}
          onClick={submit}
          className="inline-flex items-center gap-1 rounded-md bg-gold px-4 py-2 text-sm font-medium text-navy hover:bg-gold-2 disabled:opacity-50"
        >
          <CashRegister size={14} weight="bold" />
          {pending
            ? t.pos.payment.submitting
            : useReader
              ? t.pos.card.sendToReader.replace('{total}', money(totalCents / 100))
              : tl.payTogetherSubmit.replace('{amount}', money(totalCents / 100))}
        </button>
      </Footer>
    </Modal>
  )
}
