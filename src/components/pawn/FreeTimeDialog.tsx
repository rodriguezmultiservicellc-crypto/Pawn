'use client'

import { useMemo, useState, useTransition } from 'react'
import { CalendarCheck, Gift } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import {
  MAX_FREE_DAYS,
  planFreeTime,
  type ChargeModel,
  type LoanMoneyEvent,
} from '@/lib/pawn/math'
import { Modal, Footer } from './RecordPaymentDialog'

/**
 * A manager gives a customer free time on a ticket: the due date moves, from
 * the CURRENT due date, and the interest for those days is not charged. No
 * money changes hands.
 *
 * Managers only — the button is hidden from everyone else and the server
 * action checks the role itself. The figures here are a preview of
 * `planFreeTime`, the same function the server runs.
 */
export type FreeTimeTicket = {
  id: string
  /** Shown when several tickets get the same free time. */
  ticketNumber: string
  loan: {
    principal: number
    monthlyRate: number
    minMonthlyCharge: number | null
    dueDate: string
    /** The loan's events: free time forgives the charge on what is still owed. */
    events: ReadonlyArray<LoanMoneyEvent>
    charge: ChargeModel
  }
}

export type FreeTimeRequest = { loan_ids: string[]; quantity: number; unit: 'periods' | 'days'; notes: string }

/**
 * One ticket (ticket page) or several of one customer (list → select →
 * Free time, Eddy 2026-12-03): the same length on each.
 */
export function FreeTimeDialog({
  tickets,
  onClose,
  onSubmit,
}: {
  tickets: ReadonlyArray<FreeTimeTicket>
  onClose: () => void
  onSubmit: (input: FreeTimeRequest) => Promise<{ error?: string; ticket?: string; ok?: boolean }>
}) {
  const { t } = useI18n()
  const tf = t.pawn.freeTime
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [quantityStr, setQuantityStr] = useState<string>('1')
  const [unit, setUnit] = useState<'periods' | 'days'>('periods')
  const [notes, setNotes] = useState<string>('')

  const many = tickets.length > 1
  const periodDays = tickets[0].loan.charge.periodDays
  const quantity = parseInt(quantityStr || '0', 10) || 0
  const days = unit === 'periods' ? quantity * periodDays : quantity
  const plans = useMemo(() => tickets.map((tk) => planFreeTime(tk.loan, days)), [tickets, days])
  const allPlanned = plans.every((p) => p !== null)
  const totalWaived = Math.round(plans.reduce((s, p) => s + (p?.interest_waived ?? 0), 0) * 100) / 100
  const tooLong = days > MAX_FREE_DAYS
  const loan = tickets[0].loan
  const plan = plans[0]

  function translateError(code: string): string {
    const known = tf.errors as Record<string, string>
    return (known[code] ?? known.generic).replace('{max}', String(MAX_FREE_DAYS))
  }

  function submit() {
    setError(null)
    startTransition(async () => {
      const res = await onSubmit({ loan_ids: tickets.map((tk) => tk.id), quantity, unit, notes })
      if (res.error) {
        const msg = translateError(res.error)
        setError(res.ticket ? tf.together.onTicket.replace('{ticket}', res.ticket).replace('{error}', msg) : msg)
      } else onClose()
    })
  }

  const INPUT =
    'block w-full rounded-xl border-2 border-border bg-background px-4 py-3 text-sm text-foreground outline-none transition-colors focus:border-blue'
  const usd = (n: number) =>
    n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 })

  return (
    <Modal title={many ? tf.together.title.replace('{n}', String(tickets.length)) : tf.title} onClose={onClose}>
      {error ? (
        <div className="mb-3 rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">
          {error}
        </div>
      ) : null}

      <div className="space-y-4">
        <p className="text-sm text-text-secondary">{tf.help}</p>

        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-sm font-medium text-foreground">{tf.quantity}</span>
            <input
              type="number"
              min={1}
              step={1}
              value={quantityStr}
              onChange={(e) => setQuantityStr(e.target.value)}
              className={INPUT}
            />
          </label>
          <label className="block space-y-1">
            <span className="text-sm font-medium text-foreground">{tf.unit}</span>
            <select
              value={unit}
              onChange={(e) => setUnit(e.target.value === 'days' ? 'days' : 'periods')}
              className={INPUT}
            >
              <option value="periods">
                {tf.unitPeriods.replace('{days}', String(periodDays))}
              </option>
              <option value="days">{tf.unitDays}</option>
            </select>
          </label>
        </div>

        {many && days > 0 && !tooLong ? (
          <div className="rounded-md border border-border bg-background/40 p-3 text-sm">
            <table className="w-full">
              <thead>
                <tr className="text-left text-xs text-muted">
                  <th className="pb-1 font-medium">{tf.together.ticket}</th>
                  <th className="pb-1 font-medium">{tf.newDueDate}</th>
                  <th className="pb-1 text-right font-medium">{tf.waived}</th>
                </tr>
              </thead>
              <tbody>
                {tickets.map((tk, i) => (
                  <tr key={tk.id} className="border-t border-border">
                    <td className="py-1 font-mono">{tk.ticketNumber}</td>
                    <td className="py-1 font-mono">
                      {plans[i]?.new_due_date ?? '—'}{' '}
                      <span className="text-xs text-muted">{tf.dueWas.replace('{date}', tk.loan.dueDate)}</span>
                    </td>
                    <td className="py-1 text-right font-mono">{plans[i] ? usd(plans[i]!.interest_waived) : '—'}</td>
                  </tr>
                ))}
                <tr className="border-t-2 border-border font-semibold">
                  <td className="py-1" colSpan={2}>{tf.together.total}</td>
                  <td className="py-1 text-right font-mono">{usd(totalWaived)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        ) : !many && plan ? (
          <div className="space-y-1 rounded-md border border-border bg-background/40 p-3 text-sm">
            <div className="flex flex-wrap items-center gap-2 text-foreground">
              <CalendarCheck size={14} weight="bold" />
              <span className="font-medium">{tf.newDueDate}:</span>
              <span className="font-mono">{plan.new_due_date}</span>
              <span className="text-xs text-muted">
                {tf.dueWas.replace('{date}', loan.dueDate)}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-foreground">
              <Gift size={14} weight="bold" />
              <span className="font-medium">{tf.waived}:</span>
              <span className="font-mono">{usd(plan.interest_waived)}</span>
            </div>
          </div>
        ) : tooLong ? (
          <p className="text-xs text-danger">{translateError('too_long')}</p>
        ) : null}

        <label className="block space-y-1">
          <span className="text-sm font-medium text-foreground">{tf.reason}</span>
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
          disabled={pending || !allPlanned || days < 1}
          onClick={submit}
          className="inline-flex items-center gap-1 rounded-md bg-gold px-4 py-2 text-sm font-medium text-navy hover:bg-gold-2 disabled:opacity-50"
        >
          <Gift size={14} weight="bold" />
          {pending ? tf.submitting : tf.submit}
        </button>
      </Footer>
    </Modal>
  )
}
