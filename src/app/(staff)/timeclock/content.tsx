'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Clock } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import { hoursText, isForgotten } from '@/lib/team/timeclock'
import type { TimeclockStore } from '@/lib/team/timeclock-server'
import { punchByPinAction, punchSelfAction, type PunchResult } from './actions'

export default function TimeClockContent({
  store,
  onClock,
  mine,
  pinsOn,
}: {
  store: TimeclockStore
  onClock: Array<{ user_id: string; name: string; since: string }>
  mine: string | null
  pinsOn: boolean
}) {
  const { t, lang } = useI18n()
  const x = t.timeclock
  const router = useRouter()
  const [pin, setPin] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()
  const time = (iso: string) =>
    new Intl.DateTimeFormat(lang === 'es' ? 'es-US' : 'en-US', { timeZone: store.timezone, hour: 'numeric', minute: '2-digit' }).format(new Date(iso))

  function show(r: PunchResult) {
    if (!r.ok) {
      setMsg({ ok: false, text: (x.errors as Record<string, string>)[r.error] ?? x.errors.failed })
      return
    }
    const text =
      r.action === 'in'
        ? x.clockedIn.replace('{name}', r.name).replace('{time}', time(r.at))
        : x.clockedOut
            .replace('{name}', r.name)
            .replace('{time}', time(r.at))
            .replace('{hours}', hoursText(r.since ? (Date.parse(r.at) - Date.parse(r.since)) / 60000 : 0))
    setMsg({ ok: true, text })
    setPin('')
    router.refresh()
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 font-display text-2xl font-bold text-foreground">
            <Clock size={24} weight="bold" className="text-gold" />
            {x.title}
          </h1>
          <p className="mt-1 text-sm text-text-secondary">{x.subtitle}</p>
        </div>
        <Link href="/timeclock/hours" className={OUTLINE_BTN}>
          {x.hoursLink}
        </Link>
      </header>

      {pinsOn ? (
        <form
          className="rounded-xl border border-border bg-card p-5"
          onSubmit={(e) => {
            e.preventDefault()
            setMsg(null)
            start(async () => show(await punchByPinAction(pin)))
          }}
        >
          <label className="block">
            <span className={`block ${LABEL}`}>{x.pinLabel}</span>
            <input
              type="password"
              inputMode="numeric"
              autoComplete="off"
              autoFocus
              maxLength={8}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
              className={`${INPUT} mt-1 h-14 text-center font-mono text-2xl tracking-[0.5em]`}
            />
          </label>
          <button type="submit" disabled={pending || pin.length < 4} className={`${PRIMARY_BTN} mt-3 h-12 w-full text-lg`}>
            {x.clock}
          </button>
        </form>
      ) : null}

      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
        <span className="text-sm text-foreground">{mine ? x.meIn.replace('{time}', time(mine)) : x.meOut}</span>
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            setMsg(null)
            start(async () => show(await punchSelfAction()))
          }}
          className={OUTLINE_BTN}
        >
          {x.clockMe}
        </button>
      </section>

      {msg ? (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3 text-base font-semibold ${msg.ok ? 'border-success/30 bg-success/10 text-foreground' : 'border-danger/30 bg-danger/5 text-danger'}`}
        >
          {msg.text}
        </div>
      ) : null}

      <section className="rounded-xl border border-border bg-card p-4">
        <h2 className="text-sm font-semibold text-navy">{x.onTheClock}</h2>
        {onClock.length === 0 ? (
          <p className="mt-2 text-sm text-text-secondary">{x.nobodyOn}</p>
        ) : (
          <ul className="mt-2 divide-y divide-border">
            {onClock.map((p) => {
              const forgot = isForgotten({ user_id: p.user_id, clock_in_at: p.since, clock_out_at: null }, store.today, store.timezone)
              return (
                <li key={p.user_id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span className="font-semibold text-foreground">{p.name}</span>
                  <span className={forgot ? 'font-semibold text-danger' : 'text-text-secondary'}>
                    {forgot ? x.forgotten : x.since.replace('{time}', time(p.since))}
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}
