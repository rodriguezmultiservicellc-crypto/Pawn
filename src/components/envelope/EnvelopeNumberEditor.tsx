'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Envelope, PencilSimple } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { setLayawayTrackingAction } from '@/app/(staff)/pos/layaways/[id]/actions'
import { setRepairTrackingAction } from '@/app/(staff)/repair/[id]/actions'

/**
 * The envelope number on a layaway's or a repair ticket's page (patches/0181,
 * 0188): shown under the number, edited in place. Audited by the action.
 */
export function EnvelopeNumberEditor({
  kind,
  id,
  value,
  inline = false,
}: {
  kind: 'layaway' | 'repair'
  id: string
  value: string | null
  /** In a meta line ("Envelope 38801 · Sale 7594"): no icon, no colon. */
  inline?: boolean
}) {
  const { t } = useI18n()
  const te = t.envelope
  const router = useRouter()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value ?? '')
  const [error, setError] = useState(false)
  const [pending, start] = useTransition()

  const save = () => {
    setError(false)
    start(async () => {
      const r =
        kind === 'layaway'
          ? await setLayawayTrackingAction({ layaway_id: id, tracking_number: draft })
          : await setRepairTrackingAction({ ticket_id: id, tracking_number: draft })
      if (!r.ok) {
        setError(true)
        return
      }
      setEditing(false)
      router.refresh()
    })
  }

  if (!editing && inline) {
    return (
      <span className="inline-flex items-center gap-1">
        <span>{te.column}</span>
        <span className={`font-mono font-semibold ${value ? 'text-foreground' : ''}`}>{value ?? te.none}</span>
        <button
          type="button"
          onClick={() => {
            setDraft(value ?? '')
            setEditing(true)
          }}
          className="inline-flex items-center gap-0.5 text-xs text-blue hover:underline"
        >
          <PencilSimple size={12} />
          {te.edit}
        </button>
      </span>
    )
  }

  if (!editing) {
    return (
      <div className="mt-1 flex items-center gap-2 text-sm">
        <Envelope size={16} className="text-muted" />
        <span className="text-muted">{te.label}:</span>
        <span className={`font-mono font-semibold ${value ? 'text-foreground' : 'text-muted'}`}>{value ?? te.none}</span>
        <button
          type="button"
          onClick={() => {
            setDraft(value ?? '')
            setEditing(true)
          }}
          className="inline-flex items-center gap-1 text-xs text-blue hover:underline"
        >
          <PencilSimple size={12} />
          {te.edit}
        </button>
      </div>
    )
  }

  return (
    <form
      className="mt-1 flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        save()
      }}
    >
      <label className="sr-only" htmlFor={`envelope-${id}`}>
        {te.label}
      </label>
      <input
        id={`envelope-${id}`}
        autoFocus
        maxLength={40}
        value={draft}
        placeholder={te.label}
        onChange={(e) => setDraft(e.target.value)}
        className="h-9 w-48 rounded-xl border-2 border-border bg-background px-3 font-mono text-sm text-foreground outline-none focus:border-blue"
      />
      <button
        type="submit"
        disabled={pending}
        className="h-9 rounded-xl bg-gold px-3 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50"
      >
        {te.save}
      </button>
      <button
        type="button"
        onClick={() => setEditing(false)}
        className="h-9 rounded-xl border border-border px-3 text-sm text-foreground hover:bg-background"
      >
        {t.common.cancel}
      </button>
      {error ? <span className="text-xs text-danger">{te.saveError}</span> : null}
    </form>
  )
}
