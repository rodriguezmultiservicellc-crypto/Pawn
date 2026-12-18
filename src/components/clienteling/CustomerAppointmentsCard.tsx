'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { CalendarBlank, Plus } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { LABEL, OUTLINE_BTN } from '@/lib/ui/ledger'
import { todayInTimezone } from '@/lib/jurisdictions/rules'
import type { AppointmentView, CustomerAppointments } from '@/lib/clienteling/appointments-server'
import { AppointmentDetail, AppointmentForm } from './AppointmentParts'

/** The customer's appointments on their Sales CRM page (patches/0327): book one, see what is coming. */
export function CustomerAppointmentsCard({
  customer,
  data,
  userId,
  canManage,
}: {
  customer: { id: string; name: string }
  data: CustomerAppointments
  userId: string
  canManage: boolean
}) {
  const { t, lang } = useI18n()
  const x = t.calendar
  const router = useRouter()
  const [booking, setBooking] = useState(false)
  const [open, setOpen] = useState<AppointmentView | null>(null)
  const [editing, setEditing] = useState<AppointmentView | null>(null)
  const locale = lang === 'es' ? 'es-US' : 'en-US'
  const when = (iso: string) =>
    new Intl.DateTimeFormat(locale, { timeZone: data.timezone, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(
      new Date(iso),
    )
  const done = () => {
    setBooking(false)
    setEditing(null)
    router.refresh()
  }

  const row = (a: AppointmentView) => (
    <li key={a.id}>
      <button type="button" onClick={() => setOpen(a)} className="w-full rounded-md px-2 py-1 text-left text-sm hover:bg-background">
        <span className="font-semibold text-foreground">{when(a.starts_at)}</span>
        <span className="text-text-secondary">
          {' '}
          · {x.kinds[a.kind]}
          {a.title ? ` · ${a.title}` : ''} · {a.assigned_name}
          {a.status !== 'scheduled' ? ` · ${x.statuses[a.status]}` : ''}
        </span>
      </button>
    </li>
  )

  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold text-foreground">
          <CalendarBlank size={18} weight="bold" className="text-text-secondary" />
          {x.card.title}
        </h2>
        <div className="flex gap-2">
          <Link href="/clienteling/calendar" className="text-sm font-semibold text-blue hover:underline">
            {x.card.calendarLink}
          </Link>
          <button type="button" onClick={() => setBooking(true)} className={`${OUTLINE_BTN} h-9 px-3`}>
            <Plus size={14} weight="bold" />
            {x.card.book}
          </button>
        </div>
      </div>
      {data.upcoming.length === 0 ? <p className="mt-2 text-sm text-text-secondary">{x.card.none}</p> : <ul className="mt-2 space-y-0.5">{data.upcoming.map(row)}</ul>}
      {data.past.length > 0 ? (
        <div className="mt-3 border-t border-border pt-2">
          <div className={LABEL}>{x.card.past}</div>
          <ul className="mt-1 space-y-0.5">{data.past.map(row)}</ul>
        </div>
      ) : null}
      {booking || editing ? (
        <AppointmentForm
          appointment={editing}
          customer={customer}
          staff={data.staff}
          userId={userId}
          canManage={canManage}
          timezone={data.timezone}
          defaultDate={todayInTimezone(data.timezone)}
          onClose={() => {
            setBooking(false)
            setEditing(null)
          }}
          onDone={done}
        />
      ) : null}
      {open ? (
        <AppointmentDetail
          appointment={open}
          userId={userId}
          canManage={canManage}
          timezone={data.timezone}
          onClose={() => setOpen(null)}
          onChange={() => {
            setEditing(open)
            setOpen(null)
          }}
        />
      ) : null}
    </section>
  )
}
