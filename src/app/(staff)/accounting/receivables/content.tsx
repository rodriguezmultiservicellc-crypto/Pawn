'use client'

import { useMemo, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useI18n } from '@/lib/i18n/context'
import { INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import { formatMoney } from '@/lib/format/money'
import { parseMoney } from '@/lib/repair/sendout'
import { PARTNER_PAY_METHODS, chargeBalance, chargeState, type ChargeState, type PartnerPayMethod } from '@/lib/repair/partners'
import type { ChargeView } from '@/lib/repair/partners-server'
import { recordChargePaymentAction, voidChargePaymentAction } from '@/app/(staff)/repair/partner-actions'
import { usePartnerError } from '@/components/repair/partner-error'

type Filter = 'owed' | 'all'

export default function ReceivablesContent({ charges, today }: { charges: ChargeView[]; today: string }) {
  const { t } = useI18n()
  const x = t.accounting.receivables
  const [filter, setFilter] = useState<Filter>('owed')
  const withState = useMemo(() => charges.map((c) => ({ c, state: chargeState(c.amount, c.paidTotal, c.dueOn, today) })), [charges, today])
  const owed = withState.filter((r) => r.state !== 'paid')
  const totalCents = owed.reduce((s, r) => s + Math.round(chargeBalance(r.c.amount, r.c.paidTotal) * 100), 0)
  const overdueCents = owed.filter((r) => r.state === 'overdue').reduce((s, r) => s + Math.round(chargeBalance(r.c.amount, r.c.paidTotal) * 100), 0)
  const shown = (filter === 'owed' ? owed : withState).sort((a, b) => (a.c.dueOn < b.c.dueOn ? -1 : a.c.dueOn > b.c.dueOn ? 1 : 0))

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display text-2xl font-bold text-foreground">{x.title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-text-secondary">{x.subtitle}</p>
      </header>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-border bg-card px-4 py-3">
          <div className={LABEL}>{x.statOwed}</div>
          <div className="font-mono text-2xl font-bold text-foreground">{formatMoney(totalCents / 100)}</div>
          <div className="text-sm text-text-secondary">{x.charges.replace('{n}', String(owed.length))}</div>
        </div>
        <div className={`rounded-xl border bg-card px-4 py-3 ${overdueCents > 0 ? 'border-danger/50' : 'border-border'}`}>
          <div className={LABEL}>{x.statOverdue}</div>
          <div className={`font-mono text-2xl font-bold ${overdueCents > 0 ? 'text-danger' : 'text-foreground'}`}>{formatMoney(overdueCents / 100)}</div>
        </div>
      </div>
      <div className="flex gap-2">
        {(['owed', 'all'] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`rounded-md border px-3 py-1.5 text-sm font-semibold ${filter === f ? 'border-navy bg-navy text-white' : 'border-border bg-card text-foreground'}`}
          >
            {x.filters[f]}
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <p className="rounded-xl border border-border bg-card px-4 py-3 text-sm text-text-secondary">{x.none}</p>
      ) : (
        <div className="space-y-3">
          {shown.map(({ c, state }) => (
            <ChargeCard key={c.id} charge={c} state={state} today={today} />
          ))}
        </div>
      )}
    </div>
  )
}

function ChargeCard({ charge: c, state, today }: { charge: ChargeView; state: ChargeState; today: string }) {
  const { t } = useI18n()
  const x = t.accounting.receivables
  const [paying, setPaying] = useState(false)
  const tone = state === 'paid' ? 'bg-success/10 text-success' : state === 'overdue' ? 'bg-danger/10 text-danger' : 'bg-info/10 text-info'
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-mono font-bold text-foreground">{c.number}</span>
        <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${tone}`}>{x.states[state]}</span>
        <span className="font-semibold text-foreground">{c.store}</span>
        <Link href={`/repair/${c.ticketId}`} className="font-mono text-sm text-blue hover:underline">
          {c.ticketNumber}
        </Link>
        <span className="text-sm text-text-secondary">{x.theirNumbers.replace('{so}', c.sendoutNumber).replace('{ticket}', c.storeTicket ?? '—')}</span>
        <span className="ml-auto text-sm text-text-secondary">{x.dates.replace('{on}', c.chargedOn).replace('{due}', c.dueOn)}</span>
      </div>
      <div className="mt-1 flex flex-wrap gap-x-4 text-sm">
        <span>{x.amount.replace('{v}', formatMoney(c.amount))}</span>
        <span>{x.paid.replace('{v}', formatMoney(c.paidTotal))}</span>
        <span className="font-semibold">{x.balance.replace('{v}', formatMoney(chargeBalance(c.amount, c.paidTotal)))}</span>
      </div>
      {c.payments.length > 0 ? (
        <ul className="mt-2 space-y-1 text-sm">
          {c.payments.map((p) => (
            <PaymentLine key={p.id} payment={p} />
          ))}
        </ul>
      ) : null}
      {state !== 'paid' && !paying ? (
        <button type="button" onClick={() => setPaying(true)} className={`${OUTLINE_BTN} mt-2 h-9 px-3`}>
          {x.recordBtn}
        </button>
      ) : null}
      {paying ? <PayForm charge={c} today={today} onDone={() => setPaying(false)} /> : null}
    </div>
  )
}

function PaymentLine({ payment: p }: { payment: ChargeView['payments'][number] }) {
  const { t } = useI18n()
  const x = t.accounting.receivables
  const router = useRouter()
  const [pending, start] = useTransition()
  const [voiding, setVoiding] = useState(false)
  const partnerError = usePartnerError()
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)

  function submit() {
    setError(null)
    if (reason.trim().length < 3) return setError(t.repairPartners.errors.repair_partner_reason_required)
    start(async () => {
      const r = await voidChargePaymentAction(p.id, reason)
      if (!r.ok) return setError(partnerError(r.error))
      setVoiding(false)
      router.refresh()
    })
  }

  return (
    <li className={p.voided || p.voidsPaymentId ? 'text-text-secondary' : ''}>
      <span className="font-mono">{p.paidOn}</span> · <span className="font-mono">{formatMoney(p.amount)}</span> · {x.methods[p.method]}
      {p.reference ? ` · ${p.reference}` : ''}
      {p.voidsPaymentId ? ` · ${x.voidLine.replace('{why}', p.voidReason ?? '')}` : ''}
      {p.voided ? ` · ${x.voided}` : ''}
      {!p.voided && !p.voidsPaymentId && !voiding ? (
        <button type="button" onClick={() => setVoiding(true)} className="ml-2 text-sm font-semibold text-danger hover:underline">
          {x.voidBtn}
        </button>
      ) : null}
      {voiding ? (
        <span className="mt-1 flex flex-wrap items-center gap-2">
          <input value={reason} maxLength={500} placeholder={x.voidReason} onChange={(e) => setReason(e.target.value)} className={`${INPUT} h-9 w-64`} />
          <button type="button" disabled={pending} onClick={submit} className={`${PRIMARY_BTN} h-9 px-3`}>
            {x.voidConfirm}
          </button>
          <button type="button" disabled={pending} onClick={() => setVoiding(false)} className={`${OUTLINE_BTN} h-9 px-3`}>
            {t.sendout.cancel}
          </button>
          {error ? <span className="text-danger">{error}</span> : null}
        </span>
      ) : null}
    </li>
  )
}

function PayForm({ charge: c, today, onDone }: { charge: ChargeView; today: string; onDone: () => void }) {
  const { t } = useI18n()
  const x = t.accounting.receivables
  const router = useRouter()
  const [pending, start] = useTransition()
  const [amount, setAmount] = useState(chargeBalance(c.amount, c.paidTotal).toFixed(2))
  const [method, setMethod] = useState<PartnerPayMethod>('check')
  const [paidOn, setPaidOn] = useState(today)
  const [reference, setReference] = useState('')
  const partnerError = usePartnerError()
  const [error, setError] = useState<string | null>(null)

  function submit() {
    setError(null)
    const a = parseMoney(amount)
    if (a == null || a === undefined || a <= 0) return setError(t.repairPartners.errors.repair_partner_amount_invalid)
    start(async () => {
      const r = await recordChargePaymentAction({ chargeId: c.id, amount: a, method, paidOn, reference })
      if (!r.ok) return setError(partnerError(r.error))
      onDone()
      router.refresh()
    })
  }

  return (
    <div className="mt-3 flex flex-wrap items-end gap-3 rounded-md border border-border bg-background p-3">
      <label className="block w-32">
        <span className={`block ${LABEL}`}>{x.payAmount}</span>
        <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${INPUT} mt-1`} />
      </label>
      <label className="block w-40">
        <span className={`block ${LABEL}`}>{x.payMethod}</span>
        <select value={method} onChange={(e) => setMethod(e.target.value as PartnerPayMethod)} className={`${INPUT} mt-1`}>
          {PARTNER_PAY_METHODS.map((m) => (
            <option key={m} value={m}>
              {x.methods[m]}
            </option>
          ))}
        </select>
      </label>
      <label className="block w-44">
        <span className={`block ${LABEL}`}>{x.payDate}</span>
        <input type="date" max={today} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} className={`${INPUT} mt-1`} />
      </label>
      <label className="block w-48">
        <span className={`block ${LABEL}`}>{x.payReference}</span>
        <input value={reference} maxLength={120} onChange={(e) => setReference(e.target.value)} className={`${INPUT} mt-1`} />
      </label>
      <button type="button" disabled={pending} onClick={submit} className={PRIMARY_BTN}>
        {pending ? t.sendout.saving : x.payConfirm}
      </button>
      <button type="button" disabled={pending} onClick={onDone} className={OUTLINE_BTN}>
        {t.sendout.cancel}
      </button>
      {error ? (
        <p role="alert" className="w-full text-sm text-danger">
          {error}
        </p>
      ) : null}
    </div>
  )
}
