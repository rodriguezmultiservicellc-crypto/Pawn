'use client'

import { useMemo } from 'react'
import { Trash } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { CARD_BRANDS, cleanAuthCode, cleanLast4 } from '@/lib/pos/card'
import { PAYMENT_REFERENCE_MAX, type PaymentType } from '@/lib/pos/payment-types'
import { planSplit, type SplitMethod } from '@/lib/pos/split-payment'

/**
 * Several tenders on one payment (patches/0196) — ONE panel for New sale,
 * a layaway payment and repair pickup. The clerk adds Cash, Card machine,
 * Check or one of the shop's payment types (Zelle…), types each amount, and
 * sees what is still owed and the change. The card READER, when offered,
 * takes whatever is left, last. The server plans the same tenders again
 * (planTenders) — this screen's math is only shown.
 */

export type TenderRow = {
  key: string
  method: SplitMethod
  typeId: string | null
  amount: string
  reference: string
  last4: string
  brand: string
  authCode: string
}

/** What the screen sends: the JSON the server's planTenders reads. */
export function tendersJson(rows: TenderRow[]): string {
  return JSON.stringify(
    rows.map((r) => ({
      method: r.method,
      amount: r.amount,
      type_id: r.typeId,
      reference: r.reference.trim() || null,
      ...(r.method === 'card' ? { last4: r.last4, brand: r.brand, auth_code: r.authCode || null } : {}),
    })),
  )
}

export function tenderPlan(due: number, rows: TenderRow[]) {
  return planSplit(
    due,
    rows.map((r) => ({ method: r.method, typeId: r.typeId, amount: Number(r.amount), reference: r.reference || null })),
  )
}

/** Can the payment be finished: every row filled, nothing left (or the reader takes the rest). */
export function tendersReady(due: number, rows: TenderRow[], restOnReader: boolean, cardSlip = true): boolean {
  if (rows.length === 0) return restOnReader && due > 0
  if (cardSlip && rows.some((r) => r.method === 'card' && (r.last4.length !== 4 || !r.brand))) return false
  const p = tenderPlan(due, rows)
  if (!p.ok) return false
  // With the reader, whatever is left goes on it (nothing left = no charge).
  return restOnReader || p.remaining === 0
}

let seq = 0
function newRow(method: SplitMethod, typeId: string | null, amount: string): TenderRow {
  seq += 1
  return { key: `t${Date.now()}_${seq}`, method, typeId, amount, reference: '', last4: '', brand: '', authCode: '' }
}

const fmt = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' })
const input =
  'h-10 rounded-md border border-border bg-card px-2.5 text-sm text-foreground outline-none focus:border-blue focus:ring-2 focus:ring-blue/10'
const chip =
  'inline-flex h-9 items-center rounded-full border border-border bg-card px-3 text-sm font-semibold text-foreground hover:border-blue hover:bg-background disabled:opacity-50'

export function TenderSplitPanel({
  due,
  types,
  rows,
  onChange,
  readerAvailable,
  restOnReader,
  onRestOnReader,
  disabled,
  cardSlip = true,
}: {
  /** Ask the card machine's slip (false where the row keeps none: repair pickup). */
  cardSlip?: boolean
  due: number
  /** The shop's ACTIVE payment types. */
  types: PaymentType[]
  rows: TenderRow[]
  onChange: (rows: TenderRow[]) => void
  /** Offer "the rest on the card reader". */
  readerAvailable: boolean
  restOnReader: boolean
  onRestOnReader: (v: boolean) => void
  disabled?: boolean
}) {
  const { t } = useI18n()
  const tt = t.tenders
  const plan = useMemo(() => tenderPlan(due, rows), [due, rows])
  const typeById = useMemo(() => new Map(types.map((ty) => [ty.id, ty])), [types])
  const left = plan.ok ? plan.remaining : rows.length === 0 ? due : null

  const add = (method: SplitMethod, typeId: string | null) => {
    // A new tender starts with what is still owed.
    const owed = plan.ok ? plan.remaining : rows.length === 0 ? due : 0
    onChange([...rows, newRow(method, typeId, owed > 0 ? owed.toFixed(2) : '')])
  }
  const set = (key: string, patch: Partial<TenderRow>) => onChange(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)))

  const labelOf = (r: TenderRow) =>
    r.typeId ? (typeById.get(r.typeId)?.name ?? tt.other) : r.method === 'cash' ? tt.cash : r.method === 'card' ? tt.cardMachine : r.method === 'check' ? tt.check : tt.other
  const asksReference = (r: TenderRow) => r.method === 'check' || (r.typeId ? typeById.get(r.typeId)?.askReference === true : false)

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={disabled} onClick={() => add('cash', null)} className={chip}>
          + {tt.cash}
        </button>
        <button type="button" disabled={disabled} onClick={() => add('card', null)} className={chip}>
          + {tt.cardMachine}
        </button>
        <button type="button" disabled={disabled} onClick={() => add('check', null)} className={chip}>
          + {tt.check}
        </button>
        {types.map((ty) => (
          <button key={ty.id} type="button" disabled={disabled} onClick={() => add(ty.base, ty.id)} className={chip}>
            + {ty.name}
          </button>
        ))}
      </div>

      {rows.length > 0 ? (
        <ul className="space-y-2">
          {rows.map((r) => (
            <li key={r.key} className="rounded-lg border border-border bg-background/40 p-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="min-w-24 text-sm font-semibold text-foreground">{labelOf(r)}</span>
                <span className="inline-flex items-center gap-1 text-sm text-muted">
                  $
                  <input
                    type="text"
                    inputMode="decimal"
                    value={r.amount}
                    disabled={disabled}
                    onChange={(e) => set(r.key, { amount: e.target.value.replace(/[^0-9.]/g, '') })}
                    aria-label={r.method === 'cash' ? tt.cashReceived : tt.amount}
                    className={`${input} w-28 font-mono`}
                  />
                </span>
                {r.method === 'cash' ? <span className="text-xs text-muted">{tt.cashReceived}</span> : null}
                {asksReference(r) ? (
                  <input
                    type="text"
                    value={r.reference}
                    disabled={disabled}
                    maxLength={PAYMENT_REFERENCE_MAX}
                    onChange={(e) => set(r.key, { reference: e.target.value })}
                    placeholder={r.method === 'check' ? tt.checkNumber : tt.reference}
                    aria-label={r.method === 'check' ? tt.checkNumber : tt.reference}
                    className={`${input} w-40`}
                  />
                ) : null}
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onChange(rows.filter((x) => x.key !== r.key))}
                  aria-label={tt.remove}
                  className="ml-auto inline-flex h-9 w-9 items-center justify-center rounded-md text-muted hover:bg-danger/10 hover:text-danger"
                >
                  <Trash size={16} />
                </button>
              </div>
              {r.method === 'card' && cardSlip ? (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={r.last4}
                    disabled={disabled}
                    onChange={(e) => set(r.key, { last4: cleanLast4(e.target.value) })}
                    placeholder={tt.last4}
                    aria-label={tt.last4}
                    className={`${input} w-24 font-mono`}
                  />
                  <select
                    value={r.brand}
                    disabled={disabled}
                    onChange={(e) => set(r.key, { brand: e.target.value })}
                    aria-label={tt.brand}
                    className={`${input} w-36`}
                  >
                    <option value="">{tt.brand}</option>
                    {CARD_BRANDS.map((b) => (
                      <option key={b} value={b}>
                        {b === 'other' ? tt.other : b.toUpperCase()}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={r.authCode}
                    disabled={disabled}
                    onChange={(e) => set(r.key, { authCode: cleanAuthCode(e.target.value) })}
                    placeholder={tt.authCode}
                    aria-label={tt.authCode}
                    className={`${input} w-32 font-mono`}
                  />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {readerAvailable ? (
        <label className="flex items-center gap-2 text-sm text-foreground">
          <input
            type="checkbox"
            checked={restOnReader}
            disabled={disabled}
            onChange={(e) => onRestOnReader(e.target.checked)}
            className="h-4 w-4"
          />
          {tt.restOnReader}
        </label>
      ) : null}

      <dl className="grid grid-cols-3 gap-2 rounded-lg border border-border bg-card p-3 text-sm">
        <div>
          <dt className="text-xs text-muted">{tt.due}</dt>
          <dd className="font-mono font-semibold text-foreground">{fmt(due)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">{restOnReader ? tt.readerTakes : tt.remaining}</dt>
          <dd className={`font-mono font-semibold ${left != null && left > 0 && !restOnReader ? 'text-warning' : 'text-foreground'}`}>
            {left == null ? '—' : fmt(left)}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted">{tt.change}</dt>
          <dd className="font-mono font-semibold text-success">{plan.ok ? fmt(plan.change) : fmt(0)}</dd>
        </div>
      </dl>
      {!plan.ok && rows.length > 0 ? (
        <p className="text-xs text-danger">{plan.error === 'over_due' ? tt.overDue : tt.badAmount}</p>
      ) : null}
    </div>
  )
}
