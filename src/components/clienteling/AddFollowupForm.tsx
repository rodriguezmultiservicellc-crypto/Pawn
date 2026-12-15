'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Plus } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { FOLLOWUP_ACTIONS, mayAssignFollowupTo } from '@/lib/clienteling/followups'
import type { StaffOption } from '@/lib/clienteling/server'
import { addFollowupAction } from '@/app/(staff)/clienteling/actions'

const input =
  'w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10'

export function AddFollowupForm({
  customerId,
  userId,
  canManage,
  customerSalesperson,
  staff,
  today,
  opportunities,
}: {
  customerId: string
  userId: string
  canManage: boolean
  /** customers.salesperson_id, or null. */
  customerSalesperson: string | null
  staff: StaffOption[]
  /** The shop's today, YYYY-MM-DD: the form's default day. */
  today: string
  /** The customer's OPEN opportunities: the follow-up may be about one (set once, never changed). */
  opportunities: { id: string; title: string }[]
}) {
  const { t } = useI18n()
  const c = t.clienteling
  const f = c.followups
  const errors = c.errors as Record<string, string>
  const router = useRouter()
  const [pending, start] = useTransition()
  const [showing, setShowing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const blank = { action: 'call', title: '', note: '', due_on: today, due_time: '', assignTo: userId, opportunityId: '' }
  const [v, setV] = useState(blank)

  // Who this person may give it to: themselves, nobody, the customer's
  // salesperson — the whole list for a manager (the server checks again).
  const people = staff.filter((s) => s.id !== userId && mayAssignFollowupTo({ to: s.id, userId, customerSalesperson, canManage }))

  const save = () =>
    start(async () => {
      const r = await addFollowupAction({
        customerId,
        action: v.action,
        title: v.title,
        note: v.note,
        due_on: v.due_on,
        due_time: v.due_time,
        assignTo: v.assignTo === '' ? null : v.assignTo,
        opportunityId: v.opportunityId === '' ? null : v.opportunityId,
      })
      if (r.ok) {
        setError(null)
        setV(blank)
        setShowing(false)
        router.refresh()
      } else {
        // Here 'not_allowed' is about who the follow-up is FOR.
        setError(r.error === 'not_allowed' ? f.cannotGive : errors[r.error] ?? errors.failed)
      }
    })

  if (!showing) {
    return (
      <button
        type="button"
        className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground hover:bg-background"
        onClick={() => setShowing(true)}
      >
        <Plus size={14} weight="bold" />
        {f.add}
      </button>
    )
  }

  return (
    <div className="rounded-xl border border-border bg-background p-3">
      {error ? (
        <p role="alert" className="mb-2 rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      ) : null}
      <div className="grid gap-2 sm:grid-cols-6">
        <label className="text-xs font-semibold text-text-secondary sm:col-span-4">
          {f.what}
          <input className={`${input} mt-1`} value={v.title} maxLength={120} placeholder={f.whatPlaceholder} onChange={(e) => setV({ ...v, title: e.target.value })} />
        </label>
        <label className="text-xs font-semibold text-text-secondary sm:col-span-2">
          {f.action}
          <select className={`${input} mt-1`} value={v.action} onChange={(e) => setV({ ...v, action: e.target.value })}>
            {FOLLOWUP_ACTIONS.map((a) => (
              <option key={a} value={a}>
                {f.actions[a]}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-semibold text-text-secondary sm:col-span-2">
          {f.dueOn}
          <input type="date" className={`${input} mt-1`} value={v.due_on} onChange={(e) => setV({ ...v, due_on: e.target.value })} />
        </label>
        <label className="text-xs font-semibold text-text-secondary sm:col-span-2">
          {f.dueTime}
          <input type="time" className={`${input} mt-1`} value={v.due_time} onChange={(e) => setV({ ...v, due_time: e.target.value })} />
          {v.action === 'appointment' ? <span className="mt-0.5 block font-normal text-muted">{f.dueTimeHelp}</span> : null}
        </label>
        <label className="text-xs font-semibold text-text-secondary sm:col-span-2">
          {f.assignTo}
          <select className={`${input} mt-1`} value={v.assignTo} onChange={(e) => setV({ ...v, assignTo: e.target.value })}>
            <option value={userId}>{f.me}</option>
            <option value="">{f.nobody}</option>
            {people.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        {opportunities.length > 0 ? (
          <label className="text-xs font-semibold text-text-secondary sm:col-span-6">
            {f.about}
            <select className={`${input} mt-1`} value={v.opportunityId} onChange={(e) => setV({ ...v, opportunityId: e.target.value })}>
              <option value="">{f.aboutNone}</option>
              {opportunities.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.title}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="text-xs font-semibold text-text-secondary sm:col-span-6">
          {f.note}
          <textarea className={`${input} mt-1`} rows={2} maxLength={1000} value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} />
        </label>
      </div>
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50"
          disabled={pending || v.title.trim() === ''}
          onClick={save}
        >
          {pending ? f.saving : f.save}
        </button>
        <button
          type="button"
          className="rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground hover:bg-background disabled:opacity-50"
          disabled={pending}
          onClick={() => {
            setShowing(false)
            setError(null)
          }}
        >
          {f.cancel}
        </button>
      </div>
    </div>
  )
}
