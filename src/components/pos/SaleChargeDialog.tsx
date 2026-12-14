'use client'

import { useState } from 'react'
import { CashRegister } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { moneyCents } from '@/lib/pos/cash-change'
import { PAYMENT_REFERENCE_MAX, type PaymentType } from '@/lib/pos/payment-types'
import type { SplitMethod } from '@/lib/pos/split-payment'
import { Modal, Footer } from './Modal'
import { CashReceivedBox, cashReceivedOk } from './CashReceivedBox'
import { CardSlipFields, EMPTY_SLIP, slipComplete, type CardSlip } from './CardSlipFields'
import { TenderSplitPanel, tenderPlan, tendersJson, tendersReady, type TenderRow } from './TenderSplitPanel'

const money = (cents: number) =>
  (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 })

const inputCls =
  'block w-full rounded-xl border-2 border-border bg-background px-4 py-3 font-mono text-sm text-foreground outline-none transition-colors focus:border-blue'

/** What the clerk chose; Cart books it through the existing sale paths. */
export type SaleChargeChoice =
  /** Exact cash: one cash payment of the total. */
  | { kind: 'cash' }
  /** Plain card: the card dialog (reader or card machine slip) takes over. */
  | { kind: 'card' }
  /** One or more tenders (cash with change, check, Zelle…, split). */
  | { kind: 'tenders'; json: string }
  /** Split with the card reader taking what the tenders leave. */
  | { kind: 'tenders_then_reader'; json: string; rest: number }

/**
 * New sale → Charge (Eddy, 2026-12-08: "a popup similar to the layaway to
 * choose the payment type"). The same look as LayawayPaymentDialog: One
 * payment (a button per payment type, cash received + change) or Split
 * payment. The sale is always paid in full here — a part payment is a
 * layaway. Nothing is booked in this dialog: it hands the choice back to
 * the cart, which sends it as before (cash / card / split tenders, the
 * server plans them again with planTenders).
 *
 * Store credit (Eddy, 2026-12-14): when the customer has some, the popup
 * offers to use it first. Everything below then works on what is LEFT to pay;
 * the credit used is handed back with the choice, and the server spends it
 * before the other tender.
 */
export function SaleChargeDialog({
  total,
  busy,
  paymentTypes,
  readerAvailable,
  storeCreditBalance = 0,
  onCancel,
  onChoose,
}: {
  /** The sale's total. */
  total: number
  /** The picked customer's store credit (0 = none, or off for the shop). */
  storeCreditBalance?: number
  busy?: boolean
  paymentTypes: PaymentType[]
  /** A paired reader the sale can be charged on (split: "rest on the reader"). */
  readerAvailable: boolean
  onCancel: () => void
  /** storeCredit = the credit to spend first (0 = none). */
  onChoose: (choice: SaleChargeChoice, storeCredit: number) => void
}) {
  const { t } = useI18n()
  const ts = t.pos.sale
  const tp = t.pos.payment
  const [split, setSplit] = useState(false)
  // 'cash' | 'card' | 'check' | 'other' | 'type:<id>' (a shop payment type).
  const [methodKey, setMethodKey] = useState<string>('cash')
  const typeId = methodKey.startsWith('type:') ? methodKey.slice(5) : null
  const payType = typeId ? (paymentTypes.find((p) => p.id === typeId) ?? null) : null
  const method: SplitMethod = payType ? payType.base : (methodKey as SplitMethod)
  const [received, setReceived] = useState('')
  const [reference, setReference] = useState('')
  const [slip, setSlip] = useState<CardSlip>(EMPTY_SLIP)
  const [splitRows, setSplitRows] = useState<TenderRow[]>([])
  const [splitReader, setSplitReader] = useState(false)

  // Store credit used first; `totalCents` below is what is left to pay.
  const [creditText, setCreditText] = useState('')
  const saleCents = Math.round(total * 100)
  const maxCreditCents = Math.max(0, Math.min(saleCents, Math.round(storeCreditBalance * 100)))
  const typedCredit = creditText.trim() === '' ? 0 : moneyCents(creditText)
  const creditOk = Number.isFinite(typedCredit) && typedCredit >= 0 && typedCredit <= maxCreditCents
  const creditCents = creditOk ? typedCredit : 0
  const credit = creditCents / 100
  const totalCents = saleCents - creditCents
  const due = totalCents / 100
  /** The credit covers the whole sale: no other payment to choose. */
  const allCredit = creditCents > 0 && totalCents === 0
  const isCash = method === 'cash'
  // A shop payment type built on card keeps the card machine's slip; plain
  // Card goes on to the card dialog (reader or machine).
  const plainCard = method === 'card' && !payType
  const typeCard = method === 'card' && !!payType
  const asksRef = method === 'check' || payType?.askReference === true
  const blocked =
    !creditOk || (!allCredit && ((isCash && !cashReceivedOk(received, totalCents)) || (typeCard && !slipComplete(slip))))
  const splitBlocked = !creditOk || !tendersReady(due, splitRows, splitReader)

  function submitOne() {
    if (blocked || busy) return
    // Paid in full with store credit: nothing else to take.
    if (allCredit) return onChoose({ kind: 'cash' }, credit)
    if (plainCard) return onChoose({ kind: 'card' }, credit)
    if (isCash) {
      const c = moneyCents(received)
      // Exact cash, or what was handed over (the server books the total and
      // hands back the change — planTenders).
      if (!Number.isFinite(c) || c === totalCents) return onChoose({ kind: 'cash' }, credit)
      return onChoose(
        {
          kind: 'tenders',
          json: JSON.stringify([{ method: 'cash', amount: (c / 100).toFixed(2), type_id: null, reference: null }]),
        },
        credit,
      )
    }
    onChoose(
      {
      kind: 'tenders',
      json: JSON.stringify([
        {
          method,
          amount: (totalCents / 100).toFixed(2),
          type_id: typeId,
          reference: asksRef ? reference.trim() || null : null,
          ...(method === 'card' ? { last4: slip.last4, brand: slip.brand, auth_code: slip.auth_code || null } : {}),
        },
      ]),
      },
      credit,
    )
  }

  function submitSplit() {
    if (splitBlocked || busy) return
    const plan = splitRows.length ? tenderPlan(due, splitRows) : null
    const rest = plan ? (plan.ok ? plan.remaining : 0) : due
    if (splitReader && rest > 0) return onChoose({ kind: 'tenders_then_reader', json: tendersJson(splitRows), rest }, credit)
    onChoose({ kind: 'tenders', json: tendersJson(splitRows) }, credit)
  }

  const totalBox = (
    <div className="space-y-2">
      {maxCreditCents > 0 ? (
        <div className="rounded-xl border border-border bg-card px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="font-medium text-foreground">
              {ts.storeCreditAvailable.replace('{amount}', money(Math.round(storeCreditBalance * 100)))}
            </span>
            <button
              type="button"
              onClick={() => setCreditText((maxCreditCents / 100).toFixed(2))}
              className="font-semibold text-blue hover:underline"
            >
              {ts.storeCreditUseMax.replace('{amount}', money(maxCreditCents))}
            </button>
          </div>
          <label className="mt-2 block space-y-1">
            <span className="text-sm font-medium text-foreground">{ts.storeCreditUse}</span>
            <input
              inputMode="decimal"
              value={creditText}
              placeholder="0.00"
              onChange={(e) => setCreditText(e.target.value)}
              className={inputCls}
            />
          </label>
          {!creditOk ? (
            <p className="mt-1 text-xs text-danger">{ts.storeCreditTooMuch.replace('{amount}', money(maxCreditCents))}</p>
          ) : null}
        </div>
      ) : null}
      <div className="flex items-center justify-between rounded-xl border border-border bg-background/50 px-4 py-2 text-sm">
        <span className="text-muted">{creditCents > 0 ? ts.storeCreditLeftToPay : ts.totalDue}</span>
        <span className="font-mono text-base font-bold text-foreground">{money(totalCents)}</span>
      </div>
    </div>
  )

  const cancelBtn = (
    <button
      type="button"
      onClick={onCancel}
      className="rounded-md border border-border bg-card px-4 py-2 text-sm text-foreground hover:bg-background hover:text-foreground"
    >
      {t.common.cancel}
    </button>
  )

  return (
    <Modal title={ts.charge.replace('{amount}', money(saleCents))} onClose={onCancel}>
      <div role="radiogroup" aria-label={t.tenders.mode} className={`mb-4 overflow-hidden rounded-md border border-foreground ${allCredit ? 'hidden' : 'inline-flex'}`}>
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

      {allCredit ? (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            submitOne()
          }}
        >
          {totalBox}
          <Footer>
            {cancelBtn}
            <button
              type="submit"
              disabled={busy || blocked}
              className="inline-flex items-center gap-1 rounded-md bg-gold px-4 py-2 text-sm font-medium text-navy hover:bg-gold-2 disabled:opacity-50"
            >
              <CashRegister size={14} weight="bold" />
              {busy ? tp.submitting : ts.storeCreditPayAll.replace('{amount}', money(creditCents))}
            </button>
          </Footer>
        </form>
      ) : split ? (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            submitSplit()
          }}
        >
          {totalBox}
          <TenderSplitPanel
            due={due}
            types={paymentTypes}
            rows={splitRows}
            onChange={setSplitRows}
            readerAvailable={readerAvailable}
            restOnReader={splitReader}
            onRestOnReader={setSplitReader}
            disabled={busy}
          />
          <Footer>
            {cancelBtn}
            <button
              type="submit"
              disabled={busy || splitBlocked}
              className="inline-flex items-center gap-1 rounded-md bg-gold px-4 py-2 text-sm font-medium text-navy hover:bg-gold-2 disabled:opacity-50"
            >
              <CashRegister size={14} weight="bold" />
              {busy ? tp.submitting : t.tenders.complete}
            </button>
          </Footer>
        </form>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            submitOne()
          }}
        >
          {totalBox}

          <div className="space-y-1">
            <span className="text-sm font-medium text-foreground">{tp.method}</span>
            <div role="radiogroup" aria-label={tp.method} className="flex flex-wrap gap-2">
              {[
                { key: 'cash', label: tp.methodCash },
                { key: 'card', label: tp.methodCard },
                { key: 'check', label: tp.methodCheck },
                ...paymentTypes.map((p) => ({ key: `type:${p.id}`, label: p.name })),
                { key: 'other', label: tp.methodOther },
              ].map((m) => (
                <button
                  key={m.key}
                  type="button"
                  role="radio"
                  aria-checked={methodKey === m.key}
                  onClick={() => setMethodKey(m.key)}
                  className={`min-h-11 rounded-xl border-2 px-4 text-sm font-bold transition-colors ${
                    methodKey === m.key ? 'border-navy bg-navy text-white' : 'border-border bg-card text-foreground hover:border-blue'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {typeCard ? <CardSlipFields value={slip} onChange={setSlip} /> : null}
          {asksRef ? (
            <label className="block space-y-1">
              <span className="text-sm font-medium text-foreground">
                {method === 'check' ? t.tenders.checkNumber : t.tenders.reference}
              </span>
              <input
                value={reference}
                maxLength={PAYMENT_REFERENCE_MAX}
                onChange={(e) => setReference(e.target.value)}
                className={inputCls}
              />
            </label>
          ) : null}
          {isCash ? <CashReceivedBox received={received} onChange={setReceived} paymentCents={totalCents} /> : null}

          <Footer>
            {cancelBtn}
            <button
              type="submit"
              autoFocus
              disabled={busy || blocked}
              className="inline-flex items-center gap-1 rounded-md bg-gold px-4 py-2 text-sm font-medium text-navy hover:bg-gold-2 disabled:opacity-50"
            >
              <CashRegister size={14} weight="bold" />
              {busy ? tp.submitting : ts.charge.replace('{amount}', money(totalCents))}
            </button>
          </Footer>
        </form>
      )}
    </Modal>
  )
}
