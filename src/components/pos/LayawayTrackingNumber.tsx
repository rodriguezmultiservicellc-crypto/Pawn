'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Envelope, PencilSimple } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { setLayawayTrackingAction } from '@/app/(staff)/pos/layaways/[id]/actions'

/**
 * The layaway's envelope / tracking number on its page (patches/0181): shown
 * under the layaway number, edited in place.
 */
export function LayawayTrackingNumber({ layawayId, value }: { layawayId: string; value: string | null }) {
  const { t } = useI18n()
  const tl = t.pos.layaway
  const router = useRouter()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value ?? '')
  const [error, setError] = useState(false)
  const [pending, start] = useTransition()

  const save = () => {
    setError(false)
    start(async () => {
      const r = await setLayawayTrackingAction({ layaway_id: layawayId, tracking_number: draft })
      if (!r.ok) {
        setError(true)
        return
      }
      setEditing(false)
      router.refresh()
    })
  }

  if (!editing) {
    return (
      <div className="mt-1 flex items-center gap-2 text-sm">
        <Envelope size={16} className="text-muted" />
        <span className="text-muted">{tl.trackingNumber}:</span>
        <span className={`font-mono font-semibold ${value ? 'text-foreground' : 'text-muted'}`}>{value ?? tl.trackingNone}</span>
        <button
          type="button"
          onClick={() => {
            setDraft(value ?? '')
            setEditing(true)
          }}
          className="inline-flex items-center gap-1 text-xs text-blue hover:underline"
        >
          <PencilSimple size={12} />
          {tl.trackingEdit}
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
      <label className="sr-only" htmlFor={`tracking-${layawayId}`}>
        {tl.trackingNumber}
      </label>
      <input
        id={`tracking-${layawayId}`}
        autoFocus
        maxLength={40}
        value={draft}
        placeholder={tl.trackingNumber}
        onChange={(e) => setDraft(e.target.value)}
        className="h-9 w-48 rounded-xl border-2 border-border bg-background px-3 font-mono text-sm text-foreground outline-none focus:border-blue"
      />
      <button
        type="submit"
        disabled={pending}
        className="h-9 rounded-xl bg-gold px-3 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50"
      >
        {tl.trackingSave}
      </button>
      <button
        type="button"
        onClick={() => setEditing(false)}
        className="h-9 rounded-xl border border-border px-3 text-sm text-foreground hover:bg-background"
      >
        {t.common.cancel}
      </button>
      {error ? <span className="text-xs text-danger">{tl.trackingError}</span> : null}
    </form>
  )
}
