'use client'

/**
 * Sales CRM appointments (patches/0327): the book / change form and the
 * appointment's popup — shared by the Calendar page and the customer's Sales
 * CRM page. Every rule is checked again by the actions and the database.
 */

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useI18n } from '@/lib/i18n/context'
import { INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import CustomerPicker from '@/components/customers/CustomerPicker'
import {
  APPOINTMENT_KINDS,
  APPOINTMENT_LENGTHS,
  mayActOnAppointment,
  shopClock,
  type AppointmentCloseStatus,
} from '@/lib/clienteling/appointments'
import type { AppointmentView } from '@/lib/clienteling/appointments-server'
import type { StaffOption } from '@/lib/clienteling/server'
import {
  bookAppointmentAction,
  closeAppointmentAction,
  updateAppointmentAction,
  type AppointmentActionError,
} from '@/app/(staff)/clienteling/appointment-actions'

export function useAppointmentError() {
  const { t } = useI18n()
  return (code: AppointmentActionError) => (t.calendar.errors as Record<string, string>)[code] ?? t.calendar.errors.failed
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy/40 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-border bg-card p-5 shadow-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="font-semibold text-foreground">{title}</h2>
        {children}
      </div>
    </div>
  )
}

/** A length's words: "45 min", "1 h", "1 h 30 min". */
function lengthText(n: number, f: { minutes: string; hours: string }) {
  if (n < 60) return f.minutes.replace('{n}', String(n))
  const h = Math.floor(n / 60)
  const m = n % 60
  return f.hours.replace('{n}', String(h)) + (m ? ` ${f.minutes.replace('{n}', String(m))}` : '')
}

export function AppointmentForm({
  appointment,
  customer,
  staff,
  userId,
  canManage,
  timezone,
  defaultDate,
  defaultWith,
  onClose,
  onDone,
}: {
  /** Set = change this one; null = book a new one. */
  appointment: AppointmentView | null
  /** A fixed customer (their Sales CRM page); null = pick one. */
  customer: { id: string; name: string } | null
  staff: StaffOption[]
  userId: string
  canManage: boolean
  timezone: string
  defaultDate: string
  /** Who a new appointment is with (the calendar's person); defaults to the person booking. */
  defaultWith?: string | null
  onClose: () => void
  onDone: () => void
}) {
  const { t } = useI18n()
  const x = t.calendar
  const f = x.form
  const errorText = useAppointmentError()
  const start = appointment ? shopClock(appointment.starts_at, timezone) : null
  const length = appointment ? Math.round((new Date(appointment.ends_at).getTime() - new Date(appointment.starts_at).getTime()) / 60000) : 30
  const [customerId, setCustomerId] = useState<string | null>(appointment?.customer_id ?? customer?.id ?? null)
  const [withId, setWithId] = useState(appointment?.assigned_to ?? defaultWith ?? userId)
  const [date, setDate] = useState(start?.date ?? defaultDate)
  const [time, setTime] = useState(start?.time ?? '10:00')
  const [minutes, setMinutes] = useState(length)
  const [kind, setKind] = useState<string>(appointment?.kind ?? 'consultation')
  const [title, setTitle] = useState(appointment?.title ?? '')
  const [notes, setNotes] = useState(appointment?.notes ?? '')
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const lengths = (APPOINTMENT_LENGTHS as ReadonlyArray<number>).includes(minutes) ? [...APPOINTMENT_LENGTHS] : [...APPOINTMENT_LENGTHS, minutes].sort((a, b) => a - b)
  // Who it can be with: yourself, or anyone for a manager (the action checks again).
  const people = canManage ? staff : staff.filter((s) => s.id === userId)
  const withChoices = people.some((p) => p.id === withId) ? people : [...people, { id: withId, name: appointment?.assigned_name ?? '—' }]

  function submit() {
    setError(null)
    if (!customerId) {
      setError(f.pickCustomer)
      return
    }
    const fields = { date, time, minutes, kind, title, notes }
    startTransition(async () => {
      const r = appointment
        ? await updateAppointmentAction({ ...fields, appointmentId: appointment.id, expectedAssignedTo: appointment.assigned_to, assignTo: withId })
        : await bookAppointmentAction({ ...fields, customerId, assignTo: withId })
      if (r.ok) onDone()
      else setError(errorText(r.error))
    })
  }

  return (
    <Modal title={appointment ? f.editTitle : f.newTitle} onClose={onClose}>
      <div className="mt-3 space-y-3">
        <div>
          <span className={`block ${LABEL}`}>{f.customer}</span>
          {appointment || customer ? (
            <p className="mt-1 font-semibold text-foreground">{appointment?.customer_name ?? customer?.name}</p>
          ) : (
            <div className="mt-1">
              <CustomerPicker name="appointment_customer" onChange={(c) => setCustomerId(c?.id ?? null)} />
            </div>
          )}
        </div>
        <label className="block">
          <span className={`block ${LABEL}`}>{f.with}</span>
          <select value={withId} onChange={(e) => setWithId(e.target.value)} disabled={!canManage} className={`${INPUT} mt-1`}>
            {withChoices.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-3 gap-3">
          <label className="block">
            <span className={`block ${LABEL}`}>{f.date}</span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={`${INPUT} mt-1`} />
          </label>
          <label className="block">
            <span className={`block ${LABEL}`}>{f.time}</span>
            <input type="time" step={300} value={time} onChange={(e) => setTime(e.target.value)} className={`${INPUT} mt-1`} />
          </label>
          <label className="block">
            <span className={`block ${LABEL}`}>{f.length}</span>
            <select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className={`${INPUT} mt-1`}>
              {lengths.map((n) => (
                <option key={n} value={n}>
                  {lengthText(n, f)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="block">
          <span className={`block ${LABEL}`}>{f.kind}</span>
          <select value={kind} onChange={(e) => setKind(e.target.value)} className={`${INPUT} mt-1`}>
            {APPOINTMENT_KINDS.map((k) => (
              <option key={k} value={k}>
                {x.kinds[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={`block ${LABEL}`}>{f.title}</span>
          <input value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} className={`${INPUT} mt-1`} />
        </label>
        <label className="block">
          <span className={`block ${LABEL}`}>{f.notes}</span>
          <textarea
            value={notes}
            maxLength={2000}
            rows={3}
            onChange={(e) => setNotes(e.target.value)}
            className="mt-1 block w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground outline-none focus:border-blue"
          />
        </label>
      </div>
      {error ? (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      ) : null}
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" onClick={onClose} className={OUTLINE_BTN}>
          {f.close}
        </button>
        <button type="button" disabled={pending} onClick={submit} className={`${PRIMARY_BTN} h-11`}>
          {pending ? f.saving : appointment ? f.save : f.book}
        </button>
      </div>
    </Modal>
  )
}

/** One appointment: when, who, notes, the reminder, and its actions. */
export function AppointmentDetail({
  appointment,
  userId,
  canManage,
  timezone,
  onClose,
  onChange,
}: {
  appointment: AppointmentView
  userId: string
  canManage: boolean
  timezone: string
  onClose: () => void
  /** Open the change form. */
  onChange: () => void
}) {
  const { t, lang } = useI18n()
  const x = t.calendar
  const d = x.detail
  const router = useRouter()
  const errorText = useAppointmentError()
  const [closing, setClosing] = useState<AppointmentCloseStatus | null>(null)
  const [outcome, setOutcome] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const a = appointment
  const mayAct = a.status === 'scheduled' && mayActOnAppointment({ assignedTo: a.assigned_to, userId, canManage })
  const locale = lang === 'es' ? 'es-US' : 'en-US'
  const when = `${new Intl.DateTimeFormat(locale, { timeZone: timezone, weekday: 'long', month: 'long', day: 'numeric' }).format(new Date(a.starts_at))}, ${new Intl.DateTimeFormat(locale, { timeZone: timezone, hour: 'numeric', minute: '2-digit' }).format(new Date(a.starts_at))} – ${new Intl.DateTimeFormat(locale, { timeZone: timezone, hour: 'numeric', minute: '2-digit' }).format(new Date(a.ends_at))}`
  const reminder = a.reminder_result
    ? a.reminder_result.startsWith('sent:')
      ? (d.reminderSent as Record<string, string>)[a.reminder_result.slice(5)] ?? null
      : d.reminderNotSent
    : null

  function close() {
    if (!closing) return
    setError(null)
    start(async () => {
      const r = await closeAppointmentAction({ appointmentId: a.id, expectedAssignedTo: a.assigned_to, status: closing, outcome })
      if (r.ok) {
        onClose()
        router.refresh()
      } else setError(errorText(r.error))
    })
  }

  return (
    <Modal title={`${x.kinds[a.kind]}${a.title ? ` · ${a.title}` : ''}`} onClose={onClose}>
      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className={LABEL}>{d.when}</dt>
        <dd className="text-foreground">{when}</dd>
        <dt className={LABEL}>{d.with}</dt>
        <dd className="text-foreground">{a.assigned_name}</dd>
        <dt className={LABEL}>{x.form.customer}</dt>
        <dd className="text-foreground">
          {a.customer_name}
          {a.customer_phone ? <span className="ml-2 font-mono text-text-secondary">{a.customer_phone}</span> : null}
        </dd>
      </dl>
      {a.notes ? <p className="mt-2 whitespace-pre-wrap text-sm text-text-secondary">{a.notes}</p> : null}
      <p className="mt-2 text-xs text-muted">
        {x.statuses[a.status]}
        {a.outcome ? ` · ${a.outcome}` : ''}
        {reminder ? ` · ${reminder}` : ''}
      </p>
      <Link href={`/customers/${a.customer_id}/sales-crm`} className="mt-2 inline-block text-sm font-semibold text-blue hover:underline">
        {d.openCustomer}
      </Link>
      {mayAct ? (
        closing ? (
          <div className="mt-4 space-y-2">
            <label className="block">
              <span className={`block ${LABEL}`}>{d.outcome}</span>
              <input value={outcome} maxLength={500} onChange={(e) => setOutcome(e.target.value)} className={`${INPUT} mt-1`} />
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setClosing(null)} className={OUTLINE_BTN}>
                {x.form.close}
              </button>
              <button type="button" disabled={pending} onClick={close} className={`${PRIMARY_BTN} h-11`}>
                {pending ? x.form.saving : `${d.confirm}: ${x.statuses[closing]}`}
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" onClick={onChange} className={`${OUTLINE_BTN} h-9 px-3`}>
              {d.change}
            </button>
            <button type="button" onClick={() => setClosing('done')} className={`${OUTLINE_BTN} h-9 px-3`}>
              {d.done}
            </button>
            <button type="button" onClick={() => setClosing('no_show')} className={`${OUTLINE_BTN} h-9 px-3`}>
              {d.noShow}
            </button>
            <button type="button" onClick={() => setClosing('cancelled')} className={`${OUTLINE_BTN} h-9 px-3`}>
              {d.cancel}
            </button>
          </div>
        )
      ) : null}
      {error ? (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      ) : null}
      {!closing ? (
        <div className="mt-4 flex justify-end">
          <button type="button" onClick={onClose} className={OUTLINE_BTN}>
            {x.form.close}
          </button>
        </div>
      ) : null}
    </Modal>
  )
}
