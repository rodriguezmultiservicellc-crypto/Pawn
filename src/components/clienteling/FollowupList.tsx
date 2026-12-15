'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { CalendarCheck, ChatCircleText, Clock, HandGrabbing, NotePencil, Phone, X } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { SNOOZE_CHOICES, addDays, isUnassigned, mayActOnFollowup, telHref } from '@/lib/clienteling/followups'
import { TIMELINE_CHANGED } from '@/lib/clienteling/timeline'
import type { FollowupView } from '@/lib/clienteling/followups-server'
import type { StaffOption } from '@/lib/clienteling/server'
import { useFollowupTitle } from './useFollowupTitle'
import { assignFollowupAction, closeFollowupAction, snoozeFollowupAction } from '@/app/(staff)/clienteling/actions'

type Box = 'done' | 'dismissed' | 'snooze' | 'give'

const btn = 'inline-flex items-center gap-1 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs text-foreground hover:bg-background disabled:opacity-50'
const input =
  'w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10'

function daysBetween(from: string, to: string): number {
  const [y1, m1, d1] = from.split('-').map(Number)
  const [y2, m2, d2] = to.split('-').map(Number)
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000)
}

/** "2:30 PM" from 'HH:MM' (the shop's clock: no timezone math). */
function clock(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number)
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}

/**
 * A row's Log / Message button: the customer's Sales CRM page with that form
 * open and this follow-up picked to be marked done. A "text" or "email"
 * follow-up starts the message on that channel. A link: it writes nothing.
 */
function contactHref(r: FollowupView, form: 'log' | 'message'): string {
  const channel = form === 'message' && r.action === 'email' ? '&channel=email' : form === 'message' && r.action === 'text' ? '&channel=sms' : ''
  return `/customers/${r.customer_id}/sales-crm?do=${form}&followup=${r.id}${channel}#crm-contact`
}

export function FollowupList({
  rows,
  userId,
  canManage,
  staff,
  today,
  showCustomer,
  empty,
}: {
  /** OPEN follow-ups. */
  rows: FollowupView[]
  userId: string
  /** 'clienteling.manage' */
  canManage: boolean
  /** The people who can hold a follow-up (also: who is still "active"). */
  staff: StaffOption[]
  /** The shop's today, YYYY-MM-DD. */
  today: string
  /** My day shows the customer on each row; the customer's own Sales CRM page does not. */
  showCustomer: boolean
  /** Text shown when the list is empty; nothing when omitted. */
  empty?: string
}) {
  const { t } = useI18n()
  const c = t.clienteling
  const f = c.followups
  const errors = c.errors as Record<string, string>
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  /** Which row has its "what happened" / snooze / give box open. */
  const [open, setOpen] = useState<{ id: string; box: Box } | null>(null)
  const [outcome, setOutcome] = useState('')
  const [day, setDay] = useState('')
  const [to, setTo] = useState('')
  const activeStaff = new Set(staff.map((s) => s.id))
  const titleOf = useFollowupTitle()

  const run = (work: () => Promise<{ ok: true } | { ok: false; error: string }>) =>
    start(async () => {
      const r = await work()
      if (r.ok) {
        // A finished follow-up shows on the customer's timeline.
        window.dispatchEvent(new Event(TIMELINE_CHANGED))
        setError(null)
        setOpen(null)
        setOutcome('')
        setDay('')
        setTo('')
        router.refresh()
      } else {
        // On a follow-up 'not_allowed' means it is someone else's (c.errors' own
        // text for it is about a customer's salesperson).
        setError(r.error === 'not_allowed' ? f.notYours : errors[r.error] ?? errors.failed)
      }
    })
  /**
   * Opens a row's box (or closes the one that is open). What was typed in
   * another row or box never carries over; "Give to" starts on the person who
   * has the follow-up now, on Nobody when nobody on the staff list has it.
   */
  const toggle = (r: FollowupView, box: Box) => {
    const closing = open !== null && open.id === r.id && open.box === box
    setOpen(closing ? null : { id: r.id, box })
    setOutcome('')
    setDay('')
    setTo(!closing && box === 'give' && r.assigned_to !== null && activeStaff.has(r.assigned_to) ? r.assigned_to : '')
  }

  if (rows.length === 0) return empty ? <p className="text-sm text-muted">{empty}</p> : null

  return (
    <div className="space-y-2">
      {error ? (
        <p role="alert" className="rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      ) : null}
      <ul className="divide-y divide-border rounded-xl border border-border bg-card">
        {rows.map((r) => {
          const late = r.due_on < today ? daysBetween(r.due_on, today) : 0
          const nobody = isUnassigned(r.assigned_to, activeStaff)
          const mayAct = mayActOnFollowup({ assignedTo: r.assigned_to, userId, canManage, activeStaff })
          const box = open && open.id === r.id ? open.box : null
          const tel = r.customer_phone ? telHref(r.customer_phone) : null
          // What this page shows: the server refuses when it changed hands since.
          const expectedAssignedTo = r.assigned_to
          return (
            <li key={r.id} className="p-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">
                    {showCustomer ? (
                      <Link href={`/customers/${r.customer_id}/sales-crm`} className="text-blue hover:underline">
                        {r.customer_name}
                      </Link>
                    ) : null}
                    {showCustomer ? ' — ' : ''}
                    {titleOf(r)}
                    {r.rule_key ? (
                      <span className="ml-2 rounded-full border border-info/30 bg-info/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-info">
                        {c.auto.badge}
                      </span>
                    ) : null}
                  </p>
                  {r.opportunity_title ? (
                    <span className="block text-xs text-text-secondary">{f.forOpportunity.replace('{title}', r.opportunity_title)}</span>
                  ) : null}
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-text-secondary">
                    <span className="rounded-full border border-border px-2 py-0.5">{f.actions[r.action]}</span>
                    <span className={`font-mono ${late > 0 ? 'text-danger' : ''}`}>
                      {r.due_on === today ? f.dueToday : r.due_on}
                      {r.due_time ? ` ${f.at.replace('{time}', clock(r.due_time))}` : ''}
                    </span>
                    {late > 0 ? (
                      <span className="text-danger">{late === 1 ? f.dueLateOne : f.dueLate.replace('{n}', String(late))}</span>
                    ) : null}
                    <span>{nobody ? f.forNobody : f.forPerson.replace('{name}', r.assigned_name ?? '—')}</span>
                  </p>
                  {r.note ? <p className="mt-1 whitespace-pre-wrap text-xs text-muted">{r.note}</p> : null}
                </div>
                {mayAct ? (
                  <div className="flex flex-wrap gap-1.5">
                    {tel ? (
                      <a href={tel} className={btn}>
                        <Phone size={12} weight="bold" />
                        {f.callNow}
                      </a>
                    ) : null}
                    <Link href={contactHref(r, 'log')} className={btn}>
                      <NotePencil size={12} weight="bold" />
                      {f.log}
                    </Link>
                    <Link href={contactHref(r, 'message')} className={btn}>
                      <ChatCircleText size={12} weight="bold" />
                      {f.message}
                    </Link>
                    {nobody && r.assigned_to !== userId ? (
                      <button type="button" className={btn} disabled={pending} onClick={() => run(() => assignFollowupAction({ followupId: r.id, expectedAssignedTo, toUserId: userId }))}>
                        <HandGrabbing size={12} weight="bold" />
                        {f.take}
                      </button>
                    ) : null}
                    <button type="button" className={btn} disabled={pending} onClick={() => toggle(r, 'done')}>
                      <CalendarCheck size={12} weight="bold" />
                      {f.done}
                    </button>
                    <button type="button" className={btn} disabled={pending} onClick={() => toggle(r, 'snooze')}>
                      <Clock size={12} weight="bold" />
                      {f.snooze}
                    </button>
                    <button type="button" className={btn} disabled={pending} onClick={() => toggle(r, 'dismissed')}>
                      <X size={12} weight="bold" />
                      {f.dismiss}
                    </button>
                    {canManage ? (
                      <button type="button" className={btn} disabled={pending} onClick={() => toggle(r, 'give')}>
                        {f.assign}
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>

              {box === 'done' || box === 'dismissed' ? (
                <div className="mt-2 flex flex-wrap items-end gap-2">
                  <label className="min-w-0 flex-1 text-xs font-semibold text-text-secondary">
                    {f.outcome}
                    <input
                      className={`${input} mt-1`}
                      value={outcome}
                      maxLength={300}
                      placeholder={f.outcomePlaceholder}
                      onChange={(e) => setOutcome(e.target.value)}
                    />
                  </label>
                  <button
                    type="button"
                    className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50"
                    disabled={pending}
                    onClick={() => run(() => closeFollowupAction({ followupId: r.id, expectedAssignedTo, status: box, outcome }))}
                  >
                    {pending ? f.saving : f.confirm}
                  </button>
                </div>
              ) : null}

              {box === 'snooze' ? (
                <div className="mt-2 flex flex-wrap items-end gap-2">
                  {SNOOZE_CHOICES.map((choice) => (
                    <button key={choice} type="button" className={btn} disabled={pending} onClick={() => run(() => snoozeFollowupAction({ followupId: r.id, expectedAssignedTo, to: choice }))}>
                      {f.snoozeTo[choice]}
                    </button>
                  ))}
                  <label className="text-xs font-semibold text-text-secondary">
                    {f.snoozeDate}
                    <input type="date" className={`${input} mt-1`} value={day} min={addDays(today, 1)} onChange={(e) => setDay(e.target.value)} />
                  </label>
                  <button type="button" className={btn} disabled={pending || day === ''} onClick={() => run(() => snoozeFollowupAction({ followupId: r.id, expectedAssignedTo, to: day }))}>
                    {f.confirm}
                  </button>
                </div>
              ) : null}

              {box === 'give' ? (
                <div className="mt-2 flex flex-wrap items-end gap-2">
                  <label className="text-xs font-semibold text-text-secondary">
                    {f.assign}
                    <select className={`${input} mt-1`} value={to} onChange={(e) => setTo(e.target.value)}>
                      <option value="">{f.nobody}</option>
                      {staff.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button type="button" className={btn} disabled={pending} onClick={() => run(() => assignFollowupAction({ followupId: r.id, expectedAssignedTo, toUserId: to === '' ? null : to }))}>
                    {f.confirm}
                  </button>
                </div>
              ) : null}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
