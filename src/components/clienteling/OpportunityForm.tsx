'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useI18n } from '@/lib/i18n/context'
import { mayAssignFollowupTo } from '@/lib/clienteling/followups'
import { OPP_KINDS, OPP_SOURCES } from '@/lib/clienteling/opportunities'
import { TIMELINE_CHANGED } from '@/lib/clienteling/timeline'
import type { OpportunityView } from '@/lib/clienteling/opportunities-server'
import type { StaffOption } from '@/lib/clienteling/server'
import { addOpportunityAction, updateOpportunityAction } from '@/app/(staff)/clienteling/opportunity-actions'

const input =
  'w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10'

/**
 * `editing` = an OPEN opportunity being changed (what it is, value, day);
 * without it the form adds one, and asks whose it is.
 */
export function OpportunityForm({
  customerId,
  userId,
  canManage,
  customerSalesperson,
  staff,
  editing,
  onDone,
}: {
  customerId: string
  userId: string
  canManage: boolean
  /** customers.salesperson_id, or null. Only read when adding. */
  customerSalesperson: string | null
  staff: StaffOption[]
  editing: OpportunityView | null
  /** Saved or cancelled: the caller closes the form. */
  onDone: () => void
}) {
  const { t } = useI18n()
  const c = t.clienteling
  const p = c.opportunities
  const errors = c.errors as Record<string, string>
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [v, setV] = useState({
    title: editing?.title ?? '',
    kind: editing?.kind ?? 'bridal',
    source: editing?.source ?? 'walk_in',
    estimated_value: editing?.estimated_value == null ? '' : editing.estimated_value.toFixed(2),
    expected_on: editing?.expected_on ?? '',
    ownerId: userId,
  })

  // Who this person may give it to: themselves, nobody, the customer's
  // salesperson — the whole list for a manager (the server checks again).
  const people = staff.filter((s) => s.id !== userId && mayAssignFollowupTo({ to: s.id, userId, customerSalesperson, canManage }))

  const save = () =>
    start(async () => {
      const fields = { title: v.title, kind: v.kind, source: v.source, estimated_value: v.estimated_value, expected_on: v.expected_on }
      let r: { ok: true } | { ok: false; error: string }
      try {
        r = editing
          ? await updateOpportunityAction({ opportunityId: editing.id, expectedStage: editing.stage, expectedOwnerId: editing.owner_id, ...fields })
          : await addOpportunityAction({ customerId, ...fields, ownerId: v.ownerId === '' ? null : v.ownerId })
      } catch {
        r = { ok: false, error: 'failed' }
      }
      if (r.ok) {
        setError(null)
        window.dispatchEvent(new Event(TIMELINE_CHANGED))
        router.refresh()
        onDone()
      } else {
        // Adding: 'not_allowed' is about who it is FOR. Editing: it is someone else's.
        setError(r.error === 'not_allowed' ? (editing ? p.notYours : p.cannotGive) : errors[r.error] ?? errors.failed)
      }
    })

  return (
    <div className="@container rounded-xl border border-border bg-background p-3">
      {error ? (
        <p role="alert" className="mb-2 rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      ) : null}
      <div className="grid gap-2 @lg:grid-cols-6">
        <label className="text-xs font-semibold text-text-secondary @lg:col-span-6">
          {p.what}
          <input className={`${input} mt-1`} value={v.title} maxLength={120} placeholder={p.whatPlaceholder} onChange={(e) => setV({ ...v, title: e.target.value })} />
        </label>
        <label className="text-xs font-semibold text-text-secondary @lg:col-span-2">
          {p.kind}
          <select className={`${input} mt-1`} value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value as typeof v.kind })}>
            {OPP_KINDS.map((k) => (
              <option key={k} value={k}>
                {p.kinds[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-semibold text-text-secondary @lg:col-span-2">
          {p.source}
          <select className={`${input} mt-1`} value={v.source} onChange={(e) => setV({ ...v, source: e.target.value as typeof v.source })}>
            {OPP_SOURCES.map((s) => (
              <option key={s} value={s}>
                {p.sources[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-semibold text-text-secondary @lg:col-span-2">
          {p.value}
          <input
            className={`${input} mt-1 font-mono`}
            inputMode="decimal"
            value={v.estimated_value}
            placeholder="0.00"
            onChange={(e) => setV({ ...v, estimated_value: e.target.value })}
          />
        </label>
        <label className="text-xs font-semibold text-text-secondary @lg:col-span-3">
          {p.expectedOn}
          <input type="date" className={`${input} mt-1`} value={v.expected_on} onChange={(e) => setV({ ...v, expected_on: e.target.value })} />
        </label>
        {editing ? null : (
          <label className="text-xs font-semibold text-text-secondary @lg:col-span-3">
            {p.owner}
            <select className={`${input} mt-1`} value={v.ownerId} onChange={(e) => setV({ ...v, ownerId: e.target.value })}>
              <option value={userId}>{p.me}</option>
              <option value="">{p.nobody}</option>
              {people.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50"
          disabled={pending || v.title.trim() === ''}
          onClick={save}
        >
          {pending ? p.saving : p.save}
        </button>
        <button
          type="button"
          className="rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground hover:bg-background disabled:opacity-50"
          disabled={pending}
          onClick={onDone}
        >
          {p.cancel}
        </button>
      </div>
    </div>
  )
}
