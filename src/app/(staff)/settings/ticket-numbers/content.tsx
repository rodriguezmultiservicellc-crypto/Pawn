'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { ArrowLeft, CheckCircle, WarningCircle } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { formatTicketNumber, TICKET_NUMBER_MAX, type TicketCounter } from '@/lib/pawn/ticket-number'
import { setNextTicketNumberAction } from './actions'

export type CounterView = { counter: TicketCounter; next: number; highestUsed: number | null }

export default function TicketNumbersContent({ counters }: { counters: CounterView[] }) {
  const { t } = useI18n()
  const tn = t.ticketNumbers

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <Link href="/settings" className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
          <ArrowLeft size={14} weight="bold" />
          {t.common.backToSettings}
        </Link>
        <h1 className="mt-2 font-display text-2xl font-bold text-foreground">{tn.title}</h1>
        <p className="text-sm text-muted">{tn.subtitle}</p>
      </div>
      {counters.map((c) => (
        <CounterCard key={c.counter} view={c} />
      ))}
    </div>
  )
}

function CounterCard({ view }: { view: CounterView }) {
  const { t } = useI18n()
  const tn = t.ticketNumbers
  const words = view.counter === 'loan_ticket' ? tn.pawn : tn.buy
  const [next, setNext] = useState(view.next)
  const [value, setValue] = useState(String(view.next))
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()

  const n = Number(value)
  const valid = /^\d+$/.test(value.trim()) && n >= 1 && n <= TICKET_NUMBER_MAX
  const tooLow = valid && view.highestUsed != null && n <= view.highestUsed

  function save() {
    if (!valid || tooLow) return
    setMessage(null)
    start(async () => {
      const r = await setNextTicketNumberAction(view.counter, n)
      if (r.ok) {
        setNext(r.next)
        setMessage({ ok: true, text: tn.saved.replace('{n}', formatTicketNumber(view.counter, r.next)) })
      } else if (r.error === 'used') {
        setMessage({ ok: false, text: tn.used.replace('{n}', formatTicketNumber(view.counter, r.highestUsed ?? 0)) })
      } else {
        setMessage({ ok: false, text: r.error === 'bad_number' ? tn.badNumber : tn.failed })
      }
    })
  }

  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <h2 className="font-bold text-foreground">{words.title}</h2>
      <p className="mt-1 text-xs text-muted">{words.help}</p>

      <dl className="mt-3 grid grid-cols-2 gap-3">
        <div className="rounded-xl border border-border bg-background/50 px-3 py-2.5">
          <dt className="text-[11px] font-medium text-muted">{tn.nextLabel}</dt>
          <dd className="font-mono text-xl font-extrabold text-gold">{formatTicketNumber(view.counter, next)}</dd>
        </div>
        <div className="rounded-xl border border-border bg-background/50 px-3 py-2.5">
          <dt className="text-[11px] font-medium text-muted">{tn.highestLabel}</dt>
          <dd className="font-mono text-xl font-extrabold text-foreground">
            {view.highestUsed == null ? tn.noneYet : formatTicketNumber(view.counter, view.highestUsed)}
          </dd>
        </div>
      </dl>

      <form
        className="mt-3 flex flex-wrap items-end gap-3"
        onSubmit={(e) => { e.preventDefault(); save() }}
      >
        <label className="block">
          <span className="text-xs font-semibold text-foreground">{tn.newNext}</span>
          <input
            inputMode="numeric"
            value={value}
            onChange={(e) => { setValue(e.target.value.replace(/[^\d]/g, '')); setMessage(null) }}
            className="mt-1 block w-40 rounded-xl border border-border bg-background px-3 py-2 font-mono text-sm text-foreground focus:border-blue focus:outline-none"
            aria-invalid={!valid || tooLow}
          />
        </label>
        <button
          type="submit"
          disabled={pending || !valid || tooLow || n === next}
          className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:cursor-not-allowed disabled:opacity-50"
        >
          {pending ? tn.saving : tn.save}
        </button>
        {valid && !tooLow ? (
          <span className="pb-2 text-xs text-muted">{tn.preview.replace('{n}', formatTicketNumber(view.counter, n))}</span>
        ) : null}
      </form>

      {tooLow ? (
        <p className="mt-2 flex items-start gap-1.5 text-xs text-danger">
          <WarningCircle size={14} weight="bold" className="mt-0.5 shrink-0" />
          {tn.used.replace('{n}', formatTicketNumber(view.counter, view.highestUsed ?? 0))}
        </p>
      ) : !valid && value !== '' ? (
        <p className="mt-2 flex items-start gap-1.5 text-xs text-danger">
          <WarningCircle size={14} weight="bold" className="mt-0.5 shrink-0" />
          {tn.badNumber}
        </p>
      ) : null}
      {message ? (
        <p role="status" className={`mt-2 flex items-start gap-1.5 text-xs ${message.ok ? 'text-success' : 'text-danger'}`}>
          {message.ok ? <CheckCircle size={14} weight="bold" className="mt-0.5 shrink-0" /> : <WarningCircle size={14} weight="bold" className="mt-0.5 shrink-0" />}
          {message.text}
        </p>
      ) : null}
    </section>
  )
}
