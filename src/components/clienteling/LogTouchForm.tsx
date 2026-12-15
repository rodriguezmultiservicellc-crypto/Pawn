'use client'

import { useRef, useState, useTransition } from 'react'
import { useI18n } from '@/lib/i18n/context'
import { LOGGED_KINDS, TOUCH_BODY_MAX, TOUCH_OUTCOMES, type LoggedKind } from '@/lib/clienteling/touches'
import { TIMELINE_CHANGED } from '@/lib/clienteling/timeline'
import { logTouchAction } from '@/app/(staff)/clienteling/contact-actions'
import type { ContactFollowup } from './CustomerContactCard'
import { useFollowupTitle } from './useFollowupTitle'

const input =
  'w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10'
const label = 'block text-xs font-semibold text-text-secondary'
const primary =
  'rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50'
const secondary =
  'rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground hover:bg-background disabled:opacity-50'

/** Log a call or a visit, and optionally mark one of the customer's follow-ups done with it. */
export function LogTouchForm({
  customerId,
  followups,
  startFollowupId,
  onDone,
  onCancel,
}: {
  customerId: string
  /** The customer's OPEN follow-ups this person may act on. */
  followups: ContactFollowup[]
  startFollowupId: string | null
  /** Called with what to tell the person once it is saved. The card closes the form and reloads the page's data. */
  onDone: (message: string) => void
  onCancel: () => void
}) {
  const { t } = useI18n()
  const titleOf = useFollowupTitle()
  const c = t.clienteling
  const k = c.contact
  const errors = c.errors as Record<string, string>
  const outcomes = k.outcomes as Record<string, string>
  const [pending, start] = useTransition()
  // One save at a time, even for two presses before the button is drawn disabled.
  const busy = useRef(false)
  const [error, setError] = useState<string | null>(null)
  const [kind, setKind] = useState<LoggedKind>('call')
  const [outcome, setOutcome] = useState<string>(TOUCH_OUTCOMES.call[0])
  const [body, setBody] = useState('')
  const [followupId, setFollowupId] = useState(startFollowupId ?? '')

  const pickKind = (next: LoggedKind) => {
    setKind(next)
    setOutcome(TOUCH_OUTCOMES[next][0])
  }
  const save = () => {
    if (busy.current) return
    busy.current = true
    start(async () => {
      const f = followups.find((x) => x.id === followupId) ?? null
      let r: Awaited<ReturnType<typeof logTouchAction>>
      try {
        r = await logTouchAction({
          customerId,
          kind,
          outcome,
          body,
          followupId: f?.id ?? null,
          // What this page shows: the server refuses when it changed hands since.
          expectedAssignedTo: f?.assigned_to ?? null,
        })
      } catch (e) {
        busy.current = false
        throw e
      }
      if (!r.ok) {
        busy.current = false
        // On a follow-up 'not_allowed' means it is someone else's.
        setError(r.error === 'not_allowed' ? c.followups.notYours : errors[r.error] ?? errors.failed)
        return
      }
      // Saved: the lock stays on, the card closes this form.
      setError(null)
      window.dispatchEvent(new Event(TIMELINE_CHANGED))
      onDone(r.followup === 'still_open' ? `${k.logged} ${k.followupStillOpen}` : k.logged)
    })
  }

  return (
    <div className="space-y-3">
      {error ? (
        <p role="alert" className="rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}>
          {k.kind}
          <select className={`${input} mt-1`} value={kind} onChange={(e) => pickKind(e.target.value as LoggedKind)}>
            {LOGGED_KINDS.map((x) => (
              <option key={x} value={x}>
                {k.kinds[x]}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          {k.outcome}
          <select className={`${input} mt-1`} value={outcome} onChange={(e) => setOutcome(e.target.value)}>
            {TOUCH_OUTCOMES[kind].map((x) => (
              <option key={x} value={x}>
                {outcomes[x] ?? x}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className={label}>
        {k.notes}
        <textarea
          className={`${input} mt-1`}
          rows={3}
          maxLength={TOUCH_BODY_MAX}
          value={body}
          placeholder={k.notesPlaceholder}
          onChange={(e) => setBody(e.target.value)}
        />
      </label>
      {followups.length > 0 ? (
        <label className={label}>
          {k.followup}
          <select className={`${input} mt-1`} value={followupId} onChange={(e) => setFollowupId(e.target.value)}>
            <option value="">{k.followupNone}</option>
            {followups.map((f) => (
              <option key={f.id} value={f.id}>
                {titleOf(f)}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={primary} disabled={pending} onClick={save}>
          {pending ? k.saving : k.saveLog}
        </button>
        <button type="button" className={secondary} disabled={pending} onClick={onCancel}>
          {k.cancel}
        </button>
      </div>
    </div>
  )
}
