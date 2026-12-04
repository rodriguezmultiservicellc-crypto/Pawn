'use client'

import { useMemo, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, CashRegister, Printer } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { DrawerCashBreakdown } from '@/components/pos/DrawerCashBreakdown'
import { ReceiptFormatDialog } from '@/components/pos/PrintReceiptDialog'
import { RegisterStatusBadge } from '@/components/pos/Badges'
import { registerErrorText } from '@/lib/pos/register-errors'
import { DRAWER_TENDERS, type DrawerTender } from '@/lib/pos/drawer-cash-lines'
import {
  DENOMINATIONS,
  cashToBank,
  denominationTotal,
  varianceKind,
  type Denomination,
} from '@/lib/pos/registers'
import { shopDateTime } from '@/lib/pos/receipt-thermal'
import type { RegisterSessionView } from '@/lib/pos/registers-server'
import { closeRegisterAction } from '../../actions'

const fmt = (n: number): string =>
  n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 })
const r2 = (n: number): number => Math.round(n * 100) / 100
const parse = (s: string): number => {
  const v = Number.parseFloat(s)
  return Number.isFinite(v) && v >= 0 ? v : 0
}

const card = 'rounded-xl border border-border bg-card p-5'
const h2 = 'text-base font-semibold text-foreground'
const input =
  'block w-full rounded-xl border-2 border-border bg-background px-3 py-2 text-right font-mono text-sm text-foreground outline-none focus:border-blue'

export default function RegisterCloseContent({
  view,
  timezone,
  canClose,
}: {
  view: RegisterSessionView
  timezone: string
  canClose: boolean
}) {
  const { t } = useI18n()
  const tr = t.registers
  const router = useRouter()
  const closed = view.status === 'closed'

  // ── The count (open session only) ───────────────────────────────────────
  const [mode, setMode] = useState<'total' | 'denominations'>('total')
  const [cashTotal, setCashTotal] = useState('')
  const [qty, setQty] = useState<Partial<Record<Denomination, string>>>({})
  const [others, setOthers] = useState<Record<Exclude<DrawerTender, 'cash'>, string>>({
    card: '',
    check: '',
    transfer: '',
    other: '',
  })
  const [float, setFloat] = useState(view.opening_cash.toFixed(2))
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const [printing, setPrinting] = useState(false)

  const denomCounts = useMemo(
    () =>
      Object.fromEntries(DENOMINATIONS.map((d) => [d, Math.max(0, Math.floor(Number(qty[d] || 0)) || 0)])) as Record<
        Denomination,
        number
      >,
    [qty],
  )
  const countedCash = closed
    ? view.counted?.cash ?? 0
    : mode === 'denominations'
      ? denominationTotal(denomCounts)
      : parse(cashTotal)
  const counted: Record<DrawerTender, number> = closed && view.counted
    ? view.counted
    : {
        cash: countedCash,
        card: parse(others.card),
        check: parse(others.check),
        transfer: parse(others.transfer),
        other: parse(others.other),
      }
  // Every payment type with money expected or counted; cash always.
  const shown = DRAWER_TENDERS.filter(
    (k) => k === 'cash' || view.expected[k] !== 0 || counted[k] !== 0 || (!closed && k === 'card'),
  )
  const totals = shown.reduce(
    (a, k) => ({ expected: a.expected + view.expected[k], counted: a.counted + counted[k] }),
    { expected: 0, counted: 0 },
  )
  const floatNow = closed ? view.closing_float ?? 0 : parse(float)
  const toBank = closed ? view.cash_to_bank ?? 0 : cashToBank(countedCash, floatNow)
  const floatTooBig = !closed && floatNow > countedCash + 0.005

  function close() {
    setError(null)
    const fd = new FormData()
    fd.set('session_id', view.id)
    fd.set('closing_cash_counted', String(countedCash))
    if (mode === 'denominations') fd.set('denominations', JSON.stringify(denomCounts))
    fd.set('counted_card', String(counted.card))
    fd.set('counted_check', String(counted.check))
    fd.set('counted_transfer', String(counted.transfer))
    fd.set('counted_other', String(counted.other))
    fd.set('closing_float', String(floatNow))
    if (notes.trim()) fd.set('notes', notes.trim())
    start(async () => {
      const r = await closeRegisterAction(fd)
      if (r.error) {
        setError(registerErrorText(r.error, t))
        return
      }
      router.refresh()
      setPrinting(true)
    })
  }

  const diffCell = (n: number) => {
    const kind = varianceKind(n)
    return (
      <span className={`font-mono ${kind === 'balanced' ? 'text-success' : 'text-danger'}`}>
        {fmt(r2(n))} <span className="text-xs">({tr[kind]})</span>
      </span>
    )
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/sessions" className="inline-flex items-center gap-1 text-sm text-blue hover:underline">
          <ArrowLeft size={14} />
          {tr.backToPos}
        </Link>
        {closed ? (
          <button
            type="button"
            onClick={() => setPrinting(true)}
            className="inline-flex items-center gap-1 rounded-md bg-gold px-4 py-2 text-sm font-medium text-navy hover:bg-gold-2"
          >
            <Printer size={14} weight="bold" />
            {tr.print}
          </button>
        ) : null}
      </div>

      <header>
        <h1 className="font-display text-3xl font-bold">{closed ? tr.closedTitle : tr.closeRegister}</h1>
        {closed ? null : <p className="mt-1 text-sm text-muted">{tr.closeIntro}</p>}
      </header>

      {/* Register details */}
      <section className={card}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className={h2}>{tr.details}</h2>
          <RegisterStatusBadge status={view.status} />
        </div>
        <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          <Detail label={tr.register} value={view.register.name} />
          {view.closure_number != null ? <Detail label={tr.closureNumber} value={String(view.closure_number)} mono /> : null}
          <Detail label={tr.openingTime} value={shopDateTime(view.opened_at, timezone)} />
          {view.opened_by ? <Detail label={tr.openedBy} value={view.opened_by} /> : null}
          {view.closed_at ? <Detail label={tr.closingTime} value={shopDateTime(view.closed_at, timezone)} /> : null}
          {view.closed_by ? <Detail label={tr.closedBy} value={view.closed_by} /> : null}
        </dl>
      </section>

      {/* Count cash */}
      {!closed ? (
        <section className={card}>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className={h2}>{tr.countCash}</h2>
              <p className="text-sm text-muted">{tr.countCashHelp}</p>
            </div>
            <div role="group" className="inline-flex overflow-hidden rounded-xl border border-border">
              {(['total', 'denominations'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={mode === m}
                  onClick={() => setMode(m)}
                  className={`px-4 py-2 text-sm font-semibold ${mode === m ? 'bg-navy text-white' : 'bg-card text-foreground hover:bg-background'}`}
                >
                  {m === 'total' ? tr.totalOnly : tr.byDenomination}
                </button>
              ))}
            </div>
          </div>
          {mode === 'total' ? (
            <label className="mt-4 block max-w-xs space-y-1">
              <span className="text-sm font-medium text-foreground">{tr.cashTotal}</span>
              <input
                inputMode="decimal"
                autoFocus
                value={cashTotal}
                onChange={(e) => setCashTotal(e.target.value)}
                placeholder="0.00"
                className={input}
              />
            </label>
          ) : (
            <table className="mt-4 w-full max-w-md text-sm">
              <thead className="text-left text-muted">
                <tr>
                  <th className="py-1 font-medium">{tr.denomination}</th>
                  <th className="py-1 font-medium">{tr.quantity}</th>
                  <th className="py-1 text-right font-medium">{tr.amount}</th>
                </tr>
              </thead>
              <tbody>
                {DENOMINATIONS.map((d) => (
                  <tr key={d} className="border-t border-border">
                    <td className="py-1 font-mono">${d}</td>
                    <td className="w-28 py-1">
                      <input
                        inputMode="numeric"
                        value={qty[d] ?? ''}
                        onChange={(e) => setQty((q) => ({ ...q, [d]: e.target.value.replace(/[^\d]/g, '') }))}
                        placeholder="0"
                        className={input}
                      />
                    </td>
                    <td className="py-1 text-right font-mono">{fmt(r2(denomCounts[d] * Number(d)))}</td>
                  </tr>
                ))}
                <tr className="border-t-2 border-foreground font-semibold">
                  <td className="py-1">{tr.cashTotal}</td>
                  <td />
                  <td className="py-1 text-right font-mono">{fmt(countedCash)}</td>
                </tr>
              </tbody>
            </table>
          )}
        </section>
      ) : null}

      {/* Payment types */}
      <section className={card}>
        <h2 className={h2}>{tr.paymentTypes}</h2>
        <table className="mt-3 w-full text-sm">
          <thead className="text-left text-muted">
            <tr>
              <th className="py-2 font-medium" />
              <th className="py-2 text-right font-medium">{tr.expected}</th>
              <th className="py-2 text-right font-medium">{tr.counted}</th>
              <th className="py-2 text-right font-medium">{tr.difference}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((k) => (
              <tr key={k} className="border-t border-border">
                <td className="py-2 font-medium text-foreground">{tr.tenders[k]}</td>
                <td className="py-2 text-right font-mono">{fmt(view.expected[k])}</td>
                <td className="w-40 py-2 text-right">
                  {closed || k === 'cash' ? (
                    <span className="font-mono">{fmt(counted[k])}</span>
                  ) : (
                    <input
                      inputMode="decimal"
                      value={others[k]}
                      onChange={(e) => setOthers((o) => ({ ...o, [k]: e.target.value }))}
                      placeholder="0.00"
                      className={input}
                    />
                  )}
                </td>
                <td className="py-2 text-right">{diffCell(counted[k] - view.expected[k])}</td>
              </tr>
            ))}
            <tr className="border-t-2 border-foreground font-semibold">
              <td className="py-2">{tr.totals}</td>
              <td className="py-2 text-right font-mono">{fmt(r2(totals.expected))}</td>
              <td className="py-2 text-right font-mono">{fmt(r2(totals.counted))}</td>
              <td className="py-2 text-right">{diffCell(totals.counted - totals.expected)}</td>
            </tr>
          </tbody>
        </table>
        {!closed ? <p className="mt-2 text-xs text-muted">{tr.cardHelp}</p> : null}
      </section>

      {/* Cash movements, float, bank */}
      <section className={card}>
        <h2 className={h2}>{tr.cashMovements}</h2>
        <div className="mt-3 grid grid-cols-1 gap-6 md:grid-cols-2">
          <div className="text-sm">
            <div className="flex justify-between py-1">
              <span>{tr.openingFloat}</span>
              <span className="font-mono">{fmt(view.opening_cash)}</span>
            </div>
            <DrawerCashBreakdown cash={view.tenders.cash} />
            <div className="flex justify-between border-t border-border py-1 font-semibold">
              <span>{tr.expectedCash}</span>
              <span className="font-mono">{fmt(view.expected.cash)}</span>
            </div>
          </div>
          <div className="space-y-3 text-sm">
            <label className="block space-y-1">
              <span className="font-medium text-foreground">{tr.closingFloat}</span>
              {closed ? (
                <div className="font-mono">{fmt(floatNow)}</div>
              ) : (
                <input inputMode="decimal" value={float} onChange={(e) => setFloat(e.target.value)} className={input} />
              )}
              <span className="block text-xs text-muted">{tr.closingFloatHelp}</span>
              {floatTooBig ? <span className="block text-xs text-danger">{t.registers.errors.floatOverCounted}</span> : null}
            </label>
            <div className="flex justify-between rounded-xl bg-background px-3 py-2 font-semibold">
              <span>{tr.cashToBank}</span>
              <span className="font-mono">{fmt(toBank)}</span>
            </div>
          </div>
        </div>
      </section>

      {/* Note + close */}
      {closed ? (
        view.notes ? (
          <section className={card}>
            <h2 className={h2}>{tr.note}</h2>
            <p className="mt-2 whitespace-pre-wrap text-sm">{view.notes}</p>
          </section>
        ) : null
      ) : (
        <section className={card}>
          <label className="block space-y-1">
            <span className={h2}>{tr.note}</span>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={tr.notePlaceholder}
              className="block w-full rounded-xl border-2 border-border bg-background px-3 py-2 text-sm outline-none focus:border-blue"
            />
          </label>
          {error ? <p role="alert" className="mt-3 text-sm text-danger">{error}</p> : null}
          {canClose ? (
            <button
              type="button"
              disabled={pending || floatTooBig}
              onClick={close}
              className="mt-4 inline-flex h-12 items-center gap-2 rounded-xl bg-gold px-6 text-base font-bold text-navy hover:bg-gold-2 disabled:opacity-50"
            >
              <CashRegister size={18} weight="bold" />
              {pending ? tr.closing : tr.closeRegister}
            </button>
          ) : (
            <p className="mt-4 text-sm text-muted">{tr.onlyManagers}</p>
          )}
        </section>
      )}

      {printing ? (
        <ReceiptFormatDialog
          body={tr.printBody}
          urlFor={(format) => `/api/print/register-close/${view.id}?format=${format}`}
          onClose={() => setPrinting(false)}
        />
      ) : null}
    </div>
  )
}

function Detail({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex justify-between gap-3 sm:block">
      <dt className="text-muted">{label}</dt>
      <dd className={`font-medium text-foreground ${mono ? 'font-mono' : ''}`}>{value}</dd>
    </div>
  )
}
