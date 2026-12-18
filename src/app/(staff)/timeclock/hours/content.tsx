'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { CaretLeft, CaretRight, FileCsv, Plus } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import { addDaysIso } from '@/lib/pawn/math'
import { shopClock } from '@/lib/clienteling/appointments'
import { hoursText, isForgotten, minutesInside } from '@/lib/team/timeclock'
import type { ShiftView, WeekView } from '@/lib/team/timeclock-server'
import { fixShiftAction, setWeekStartAction, voidShiftAction } from '../actions'

export default function HoursContent({ view, who, userId, canManage }: { view: WeekView; who: 'all' | string; userId: string; canManage: boolean }) {
  const { t, lang } = useI18n()
  const x = t.timeclock
  const h = x.hours
  const c = h.columns
  const router = useRouter()
  const { week, store, shifts, hours, staff, now } = view
  const locale = lang === 'es' ? 'es-US' : 'en-US'
  const whoParam = who === 'all' ? 'all' : who === userId ? 'me' : who
  const [dialog, setDialog] = useState<{ kind: 'fix' | 'add' | 'void'; shift: ShiftView | null } | null>(null)
  const [pending, start] = useTransition()

  const href = (date: string, w: string = whoParam) => {
    const sp = new URLSearchParams({ date })
    if (canManage) sp.set('who', w)
    return `/timeclock/hours?${sp.toString()}`
  }
  const dateLabel = (d: string) => new Intl.DateTimeFormat(locale, { timeZone: 'UTC', month: 'short', day: 'numeric' }).format(new Date(`${d}T12:00:00Z`))
  const when = (iso: string) =>
    new Intl.DateTimeFormat(locale, { timeZone: store.timezone, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso))
  const exportHref = `/api/timeclock/export?${new URLSearchParams({ date: week.from, ...(canManage ? { who: whoParam } : {}) }).toString()}`

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/timeclock" className="text-sm text-muted hover:text-foreground">
            ← {x.title}
          </Link>
          <h1 className="mt-1 font-display text-2xl font-bold text-foreground">{h.title}</h1>
          <p className="mt-1 max-w-3xl text-sm text-text-secondary">{h.subtitle}</p>
        </div>
        <a href={exportHref} className={OUTLINE_BTN}>
          <FileCsv size={16} />
          {h.export}
        </a>
      </header>

      <div className="flex flex-wrap items-end gap-3">
        <Link href={href(addDaysIso(week.from, -7))} aria-label={h.prev} className={`${OUTLINE_BTN} px-3`}>
          <CaretLeft size={16} weight="bold" />
        </Link>
        <Link href={href(store.today)} className={OUTLINE_BTN}>
          {h.thisWeek}
        </Link>
        <Link href={href(addDaysIso(week.from, 7))} aria-label={h.next} className={`${OUTLINE_BTN} px-3`}>
          <CaretRight size={16} weight="bold" />
        </Link>
        <span className="text-lg font-semibold text-foreground">{h.week.replace('{from}', dateLabel(week.from)).replace('{to}', dateLabel(week.to))}</span>
        {canManage ? (
          <div className="ml-auto flex flex-wrap items-end gap-3">
            <label className="block w-56">
              <span className={`block ${LABEL}`}>{h.who}</span>
              <select value={whoParam} onChange={(e) => router.push(href(week.from, e.target.value))} className={`${INPUT} mt-1`}>
                <option value="all">{h.everyone}</option>
                <option value="me">{h.mine}</option>
                {staff
                  .filter((s) => s.id !== userId)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </select>
            </label>
            <label className="block w-44">
              <span className={`block ${LABEL}`}>{h.weekStarts}</span>
              <select
                value={store.weekStart}
                disabled={pending}
                onChange={(e) => start(async () => {
                  await setWeekStartAction(Number(e.target.value))
                  router.refresh()
                })}
                className={`${INPUT} mt-1`}
              >
                {h.days.map((d, i) => (
                  <option key={i} value={i}>
                    {d}
                  </option>
                ))}
              </select>
            </label>
          </div>
        ) : null}
      </div>

      <section className="overflow-x-auto rounded-xl border border-border bg-card">
        <h2 className="px-4 pt-3 text-sm font-semibold text-navy">{h.byPerson}</h2>
        {hours.length === 0 ? (
          <p className="px-4 py-3 text-sm text-text-secondary">{h.none}</p>
        ) : (
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="text-left">
                <th className={`${LABEL} px-4 py-2`}>{c.person}</th>
                <th className={`${LABEL} px-4 py-2 text-right`}>{c.shifts}</th>
                <th className={`${LABEL} px-4 py-2 text-right`}>{c.regular}</th>
                <th className={`${LABEL} px-4 py-2 text-right`}>{c.overtime}</th>
                <th className={`${LABEL} px-4 py-2 text-right`}>{c.total}</th>
              </tr>
            </thead>
            <tbody>
              {hours.map((p) => (
                <tr key={p.user_id} className="border-t border-border">
                  <td className="px-4 py-2 font-semibold text-foreground">
                    {p.name}
                    {p.open ? <span className="ml-2 text-xs font-normal text-success">{h.open}</span> : null}
                  </td>
                  <td className="px-4 py-2 text-right font-mono">{p.shifts}</td>
                  <td className="px-4 py-2 text-right font-mono">{hoursText(p.regular)}</td>
                  <td className={`px-4 py-2 text-right font-mono ${p.overtime > 0 ? 'font-semibold text-warning' : ''}`}>{hoursText(p.overtime)}</td>
                  <td className="px-4 py-2 text-right font-mono font-semibold">{hoursText(p.minutes)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="overflow-x-auto rounded-xl border border-border bg-card">
        <div className="flex items-center justify-between px-4 pt-3">
          <h2 className="text-sm font-semibold text-navy">{h.shifts}</h2>
          {canManage ? (
            <button type="button" onClick={() => setDialog({ kind: 'add', shift: null })} className={`${OUTLINE_BTN} h-9 px-3`}>
              <Plus size={14} weight="bold" />
              {h.addShift}
            </button>
          ) : null}
        </div>
        {shifts.length === 0 ? (
          <p className="px-4 py-3 text-sm text-text-secondary">{h.none}</p>
        ) : (
          <table className="mt-2 w-full min-w-[860px] text-sm">
            <thead>
              <tr className="text-left">
                <th className={`${LABEL} px-4 py-2`}>{c.person}</th>
                <th className={`${LABEL} px-4 py-2`}>{c.in}</th>
                <th className={`${LABEL} px-4 py-2`}>{c.out}</th>
                <th className={`${LABEL} px-4 py-2 text-right`}>{c.length}</th>
                <th className={`${LABEL} px-4 py-2`}>{c.how}</th>
                <th className={`${LABEL} px-4 py-2`}>{c.fixes}</th>
                {canManage ? <th className="px-4 py-2" /> : null}
              </tr>
            </thead>
            <tbody>
              {shifts.map((s) => {
                const forgot = isForgotten(s, store.today, store.timezone)
                const len = minutesInside(s, s.clock_in_at, s.clock_out_at ?? now, now)
                return (
                  <tr key={s.id} className={`border-t border-border align-top ${s.voided_at ? 'text-muted line-through' : ''}`}>
                    <td className="px-4 py-2 font-semibold">{s.user_name}</td>
                    <td className="px-4 py-2">{when(s.clock_in_at)}</td>
                    <td className="px-4 py-2">
                      {s.clock_out_at ? when(s.clock_out_at) : <span className={forgot ? 'font-semibold text-danger no-underline' : 'text-success'}>{forgot ? h.forgottenTag : h.open}</span>}
                    </td>
                    <td className="px-4 py-2 text-right font-mono">{hoursText(len)}</td>
                    <td className="px-4 py-2 text-text-secondary">
                      {(h.methods as Record<string, string>)[s.in_method] ?? s.in_method}
                      {s.out_method ? ` / ${(h.methods as Record<string, string>)[s.out_method] ?? s.out_method}` : ''}
                    </td>
                    <td className="px-4 py-2 text-xs text-text-secondary">
                      {s.voided_at ? <div>{h.voided}: {s.void_reason}</div> : null}
                      {s.changes.map((ch, i) => (
                        <div key={i}>
                          {(h.fixKinds as Record<string, string>)[ch.kind] ?? ch.kind} · {ch.by}: {ch.reason}
                        </div>
                      ))}
                    </td>
                    {canManage ? (
                      <td className="px-4 py-2 text-right whitespace-nowrap">
                        {!s.voided_at ? (
                          <>
                            <button type="button" onClick={() => setDialog({ kind: 'fix', shift: s })} className="mr-2 text-sm font-semibold text-blue hover:underline">
                              {h.fix}
                            </button>
                            <button type="button" onClick={() => setDialog({ kind: 'void', shift: s })} className="text-sm font-semibold text-danger hover:underline">
                              {h.void}
                            </button>
                          </>
                        ) : null}
                      </td>
                    ) : null}
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </section>

      {dialog ? (
        <ShiftDialog
          kind={dialog.kind}
          shift={dialog.shift}
          staff={staff}
          timezone={store.timezone}
          defaultDate={store.today}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null)
            router.refresh()
          }}
        />
      ) : null}
    </div>
  )
}

function ShiftDialog({
  kind,
  shift,
  staff,
  timezone,
  defaultDate,
  onClose,
  onDone,
}: {
  kind: 'fix' | 'add' | 'void'
  shift: ShiftView | null
  staff: Array<{ id: string; name: string }>
  timezone: string
  defaultDate: string
  onClose: () => void
  onDone: () => void
}) {
  const { t } = useI18n()
  const x = t.timeclock
  const h = x.hours
  const inC = shift ? shopClock(shift.clock_in_at, timezone) : null
  const outC = shift?.clock_out_at ? shopClock(shift.clock_out_at, timezone) : null
  const [person, setPerson] = useState(shift?.user_id ?? staff[0]?.id ?? '')
  const [inDate, setInDate] = useState(inC?.date ?? defaultDate)
  const [inTime, setInTime] = useState(inC?.time ?? '09:00')
  const [outDate, setOutDate] = useState(outC?.date ?? inC?.date ?? defaultDate)
  const [outTime, setOutTime] = useState(outC?.time ?? '')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const title = kind === 'void' ? h.voidTitle : kind === 'add' ? h.addTitle : h.fixTitle.replace('{name}', shift?.user_name ?? '')

  function save() {
    setError(null)
    start(async () => {
      const r =
        kind === 'void' && shift
          ? await voidShiftAction({ shiftId: shift.id, reason })
          : await fixShiftAction({
              shiftId: kind === 'fix' && shift ? shift.id : null,
              userId: person,
              inDate,
              inTime,
              outDate: outTime ? outDate : '',
              outTime,
              reason,
            })
      if (r.ok) onDone()
      else setError((x.errors as Record<string, string>)[r.error] ?? x.errors.failed)
    })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy/40 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className="w-full max-w-md rounded-xl border border-border bg-card p-5 shadow-lg" onClick={(e) => e.stopPropagation()}>
        <h2 className="font-semibold text-foreground">{title}</h2>
        <div className="mt-3 space-y-3">
          {kind === 'add' ? (
            <label className="block">
              <span className={`block ${LABEL}`}>{h.person}</span>
              <select value={person} onChange={(e) => setPerson(e.target.value)} className={`${INPUT} mt-1`}>
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {kind !== 'void' ? (
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className={`block ${LABEL}`}>{h.inDate}</span>
                <input type="date" value={inDate} onChange={(e) => setInDate(e.target.value)} className={`${INPUT} mt-1`} />
              </label>
              <label className="block">
                <span className={`block ${LABEL}`}>{h.inTime}</span>
                <input type="time" value={inTime} onChange={(e) => setInTime(e.target.value)} className={`${INPUT} mt-1`} />
              </label>
              <label className="block">
                <span className={`block ${LABEL}`}>{h.outDate}</span>
                <input type="date" value={outDate} onChange={(e) => setOutDate(e.target.value)} className={`${INPUT} mt-1`} />
              </label>
              <label className="block">
                <span className={`block ${LABEL}`}>{h.outTime}</span>
                <input type="time" value={outTime} onChange={(e) => setOutTime(e.target.value)} className={`${INPUT} mt-1`} />
              </label>
            </div>
          ) : null}
          <label className="block">
            <span className={`block ${LABEL}`}>{h.reason}</span>
            <input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} className={`${INPUT} mt-1`} />
          </label>
        </div>
        {error ? (
          <p role="alert" className="mt-3 text-sm text-danger">
            {error}
          </p>
        ) : null}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onClose} className={OUTLINE_BTN}>
            {h.close}
          </button>
          <button type="button" disabled={pending || reason.trim() === ''} onClick={save} className={`${PRIMARY_BTN} h-11`}>
            {pending ? h.saving : h.save}
          </button>
        </div>
      </div>
    </div>
  )
}
