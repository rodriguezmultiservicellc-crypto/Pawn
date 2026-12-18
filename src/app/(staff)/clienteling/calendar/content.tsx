'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { CaretLeft, CaretRight, Plus } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { FOCUS, INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import { CALENDAR_VIEWS, GRID_END_HOUR, GRID_START_HOUR, daysBetween, gridSpan, shopClock, stepDate, type CalendarView } from '@/lib/clienteling/appointments'
import type { AppointmentView, Calendar, CalendarFollowup } from '@/lib/clienteling/appointments-server'
import { AppointmentDetail, AppointmentForm } from '@/components/clienteling/AppointmentParts'
import { useFollowupTitle } from '@/components/clienteling/useFollowupTitle'

const HOUR_PX = 48

export default function CalendarContent({ calendar, userId, canManage }: { calendar: Calendar; userId: string; canManage: boolean }) {
  const { t, lang } = useI18n()
  const x = t.calendar
  const router = useRouter()
  const followupTitle = useFollowupTitle()
  const { view, date, from, to, today, timezone, who, appointments, followups, staff } = calendar
  const locale = lang === 'es' ? 'es-US' : 'en-US'
  const [open, setOpen] = useState<AppointmentView | null>(null)
  const [form, setForm] = useState<{ appointment: AppointmentView | null; date: string } | null>(null)

  const href = (v: CalendarView, d: string, w: string = who === userId ? 'me' : who) => {
    const sp = new URLSearchParams({ view: v, date: d })
    if (canManage && w !== 'me') sp.set('who', w)
    return `/clienteling/calendar?${sp.toString()}`
  }

  // Appointments and follow-ups by the shop's day.
  const byDay = useMemo(() => {
    const appts = new Map<string, Array<AppointmentView & { start: number; end: number; time: string }>>()
    for (const a of appointments) {
      const s = shopClock(a.starts_at, timezone)
      const e = shopClock(a.ends_at, timezone)
      const list = appts.get(s.date) ?? []
      list.push({ ...a, start: s.minutes, end: e.date === s.date ? e.minutes : 24 * 60, time: s.time })
      appts.set(s.date, list)
    }
    const fups = new Map<string, CalendarFollowup[]>()
    for (const f of followups) fups.set(f.due_on, [...(fups.get(f.due_on) ?? []), f])
    return { appts, fups }
  }, [appointments, followups, timezone])

  const days = daysBetween(from, to)
  const dateLabel = (d: string, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { timeZone: 'UTC', ...opts }).format(new Date(`${d}T12:00:00Z`))
  const heading =
    view === 'month'
      ? dateLabel(date, { month: 'long', year: 'numeric' })
      : view === 'week'
        ? `${dateLabel(from, { month: 'short', day: 'numeric' })} – ${dateLabel(to, { month: 'short', day: 'numeric', year: 'numeric' })}`
        : dateLabel(date, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
  const showWho = who === 'all'
  const timeText = (hhmm: string) => new Intl.DateTimeFormat(locale, { timeZone: 'UTC', hour: 'numeric', minute: '2-digit' }).format(new Date(`2000-01-01T${hhmm}:00Z`))

  const apptChip = (a: AppointmentView & { time: string }, compact: boolean) => (
    <button
      key={a.id}
      type="button"
      onClick={() => setOpen(a)}
      className={`block w-full truncate rounded-md border-l-4 px-1.5 py-0.5 text-left text-xs ${FOCUS} ${
        a.status === 'done' ? 'border-success bg-success/10' : a.status === 'no_show' ? 'border-danger bg-danger/10' : 'border-blue bg-blue/10'
      } text-foreground hover:shadow-lg`}
    >
      <span className="font-mono">{timeText(a.time)}</span> {a.customer_name}
      {!compact ? <span className="text-text-secondary"> · {x.kinds[a.kind]}</span> : null}
      {showWho ? <span className="text-text-secondary"> · {a.assigned_name}</span> : null}
    </button>
  )
  const followupChip = (f: CalendarFollowup) => (
    <Link
      key={f.id}
      href={`/customers/${f.customer_id}/sales-crm`}
      className="block truncate rounded-md bg-warning/10 px-1.5 py-0.5 text-xs text-foreground hover:underline"
    >
      {f.due_time ? <span className="font-mono">{timeText(f.due_time)} </span> : null}
      {f.customer_name}: {followupTitle({ title: f.title, rule_key: f.rule_key, rule_vars: f.rule_vars })}
      {showWho && f.assigned_name ? <span className="text-text-secondary"> · {f.assigned_name}</span> : null}
    </Link>
  )

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-foreground">{x.title}</h1>
          <p className="mt-1 max-w-3xl text-sm text-text-secondary">{x.subtitle}</p>
        </div>
        <button type="button" onClick={() => setForm({ appointment: null, date: date < today ? today : date })} className={`${PRIMARY_BTN} h-11`}>
          <Plus size={16} weight="bold" />
          {x.newAppointment}
        </button>
      </header>

      <div className="flex flex-wrap items-end gap-3">
        <div className="flex items-center gap-1">
          <Link href={href(view, stepDate(view, date, -1))} aria-label={x.prev} className={`${OUTLINE_BTN} px-3`}>
            <CaretLeft size={16} weight="bold" />
          </Link>
          <Link href={href(view, today)} className={OUTLINE_BTN}>
            {x.today}
          </Link>
          <Link href={href(view, stepDate(view, date, 1))} aria-label={x.next} className={`${OUTLINE_BTN} px-3`}>
            <CaretRight size={16} weight="bold" />
          </Link>
        </div>
        <div className="text-lg font-semibold text-foreground">{heading}</div>
        <div className="ml-auto flex flex-wrap items-end gap-3">
          <div className="flex gap-1">
            {CALENDAR_VIEWS.map((v) => (
              <Link
                key={v}
                href={href(v, date)}
                aria-current={view === v ? 'page' : undefined}
                className={`inline-flex h-11 items-center rounded-md border px-4 text-sm font-semibold ${FOCUS} ${
                  view === v ? 'border-navy bg-navy text-white' : 'border-border bg-card text-foreground hover:bg-background'
                }`}
              >
                {x.views[v]}
              </Link>
            ))}
          </div>
          {canManage ? (
            <label className="block w-56">
              <span className={`block ${LABEL}`}>{x.whoLabel}</span>
              <select
                value={who === userId ? 'me' : who}
                onChange={(e) => router.push(href(view, date, e.target.value))}
                className={`${INPUT} mt-1`}
              >
                <option value="me">{x.whoMe}</option>
                <option value="all">{x.whoAll}</option>
                {staff
                  .filter((s) => s.id !== userId)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </select>
            </label>
          ) : null}
        </div>
      </div>

      {view === 'month' ? (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <div className="grid min-w-[720px] grid-cols-7">
            {days.slice(0, 7).map((d) => (
              <div key={`h${d}`} className={`${LABEL} border-b border-border px-2 py-1`}>
                {dateLabel(d, { weekday: 'short' })}
              </div>
            ))}
            {days.map((d) => {
              const items = [...(byDay.appts.get(d) ?? []).sort((a, b) => a.start - b.start)]
              const fups = byDay.fups.get(d) ?? []
              const shown = items.slice(0, 3)
              const extra = items.length - shown.length + fups.length
              return (
                <div key={d} className={`min-h-[110px] border-b border-r border-border p-1 ${d.slice(0, 7) !== date.slice(0, 7) ? 'bg-background/60' : ''}`}>
                  <Link
                    href={href('day', d)}
                    className={`mb-1 inline-block rounded-md px-1.5 text-xs font-semibold ${d === today ? 'bg-gold text-navy' : 'text-text-secondary hover:underline'}`}
                  >
                    {Number(d.slice(8))}
                  </Link>
                  <div className="space-y-0.5">{shown.map((a) => apptChip(a, true))}</div>
                  {extra > 0 ? (
                    <Link href={href('day', d)} className="mt-0.5 block text-xs text-blue hover:underline">
                      {x.more.replace('{n}', String(extra))}
                    </Link>
                  ) : null}
                </div>
              )
            })}
          </div>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <div className={view === 'week' ? 'min-w-[900px]' : ''}>
            {/* Day headings + the day's follow-ups. */}
            <div className="grid border-b border-border" style={{ gridTemplateColumns: `56px repeat(${days.length}, minmax(0, 1fr))` }}>
              <div className={`${LABEL} self-end px-1 py-1 text-[10px]`}>{x.followups}</div>
              {days.map((d) => (
                <div key={d} className="border-l border-border p-1">
                  <Link href={href('day', d)} className={`block text-xs font-semibold ${d === today ? 'text-blue' : 'text-text-secondary'} hover:underline`}>
                    {dateLabel(d, { weekday: 'short', month: 'short', day: 'numeric' })}
                  </Link>
                  <div className="mt-1 space-y-0.5">{(byDay.fups.get(d) ?? []).map(followupChip)}</div>
                </div>
              ))}
            </div>
            {/* The hours. */}
            <div className="grid" style={{ gridTemplateColumns: `56px repeat(${days.length}, minmax(0, 1fr))` }}>
              <div className="relative" style={{ height: (GRID_END_HOUR - GRID_START_HOUR) * HOUR_PX }}>
                {Array.from({ length: GRID_END_HOUR - GRID_START_HOUR }, (_, i) => (
                  <div key={i} className="absolute right-1 text-[10px] text-muted" style={{ top: i * HOUR_PX }}>
                    {timeText(`${String(GRID_START_HOUR + i).padStart(2, '0')}:00`)}
                  </div>
                ))}
              </div>
              {days.map((d) => {
                const items = (byDay.appts.get(d) ?? []).sort((a, b) => a.start - b.start)
                return (
                  <div key={d} className="relative border-l border-border" style={{ height: (GRID_END_HOUR - GRID_START_HOUR) * HOUR_PX }}>
                    {Array.from({ length: GRID_END_HOUR - GRID_START_HOUR }, (_, i) => (
                      <div key={i} className="absolute inset-x-0 border-t border-border/60" style={{ top: i * HOUR_PX }} />
                    ))}
                    {items.map((a, i) => {
                      const span = gridSpan(a.start, a.end)
                      // Overlapping appointments sit side by side.
                      const overlap = items.filter((b) => b.start < a.end && a.start < b.end)
                      const col = overlap.indexOf(a)
                      const width = 100 / overlap.length
                      return (
                        <div
                          key={a.id}
                          className="absolute px-0.5"
                          style={{
                            top: `${span.top * 100}%`,
                            height: `${span.height * 100}%`,
                            left: `${col * width}%`,
                            width: `${width}%`,
                            zIndex: 1 + i,
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => setOpen(a)}
                            className={`h-full w-full overflow-hidden rounded-md border-l-4 px-1.5 py-0.5 text-left text-xs ${FOCUS} ${
                              a.status === 'done' ? 'border-success bg-success/10' : a.status === 'no_show' ? 'border-danger bg-danger/10' : 'border-blue bg-blue/10'
                            } text-foreground hover:shadow-lg`}
                          >
                            <div className="font-mono">{timeText(a.time)}</div>
                            <div className="truncate font-semibold">{a.customer_name}</div>
                            <div className="truncate text-text-secondary">
                              {x.kinds[a.kind]}
                              {a.title ? ` · ${a.title}` : ''}
                            </div>
                            {showWho ? <div className="truncate text-text-secondary">{a.assigned_name}</div> : null}
                          </button>
                        </div>
                      )
                    })}
                  </div>
                )
              })}
            </div>
          </div>
          {appointments.length === 0 && followups.length === 0 ? <p className="px-4 py-3 text-sm text-text-secondary">{x.noneDay}</p> : null}
        </div>
      )}

      {open ? (
        <AppointmentDetail
          appointment={open}
          userId={userId}
          canManage={canManage}
          timezone={timezone}
          onClose={() => setOpen(null)}
          onChange={() => {
            setForm({ appointment: open, date })
            setOpen(null)
          }}
        />
      ) : null}
      {form ? (
        <AppointmentForm
          appointment={form.appointment}
          customer={null}
          staff={staff}
          userId={userId}
          canManage={canManage}
          timezone={timezone}
          defaultDate={form.date}
          defaultWith={who !== 'all' ? who : userId}
          onClose={() => setForm(null)}
          onDone={() => {
            setForm(null)
            router.refresh()
          }}
        />
      ) : null}
    </div>
  )
}
