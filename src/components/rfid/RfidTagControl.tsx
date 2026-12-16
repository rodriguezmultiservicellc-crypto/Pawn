'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Broadcast } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { tagIdForDisplay, type ItemTag, type SingleTag } from '@/lib/rfid/tags'
import { linkTagAction, retireTagAction } from '@/app/(staff)/rfid-actions'
import { useTagRead } from './useTagRead'

/**
 * A piece's / pledged item's RFID tag: shows the linked tag, and — for a
 * person with 'inventory.rfid_tags' while the store has RFID on — Link,
 * Replace and Remove. An existing link is shown even when RFID is off.
 */
export default function RfidTagControl({
  target,
  tag,
  canEdit,
  compact = false,
}: {
  target: { inventoryItemId: string } | { collateralItemId: string }
  tag: ItemTag | null
  canEdit: boolean
  compact?: boolean
}) {
  const { t } = useI18n()
  const tr = t.tags.rfid
  const router = useRouter()
  const [reading, setReading] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()

  function errorText(code: string, onCode?: string): string {
    const text = (tr.errors as Record<string, string>)[code] ?? tr.errors.rfid_failed
    return text.replace('{code}', onCode ?? '')
  }

  function onSettled(r: SingleTag) {
    if (!r.ok) {
      setMsg({ ok: false, text: errorText(r.reason) })
      return
    }
    start(async () => {
      const res = await linkTagAction({ epc: r.epc, ...target })
      if (res.ok) {
        setReading(false)
        setMsg({ ok: true, text: res.replaced ? tr.replacedOk : tr.linkedOk })
        router.refresh()
      } else setMsg({ ok: false, text: errorText(res.error, res.code) })
    })
  }
  const reader = useTagRead(onSettled)

  function remove() {
    if (!tag || !window.confirm(tr.removeConfirm.replace('{tag}', tagIdForDisplay(tag.epc)))) return
    start(async () => {
      const res = await retireTagAction(tag.id)
      setMsg(res.ok ? { ok: true, text: tr.removedOk } : { ok: false, text: errorText(res.error) })
      if (res.ok) router.refresh()
    })
  }

  if (!tag && !canEdit) return null

  const btn = 'rounded-xl border border-border bg-card px-3 py-1.5 text-sm text-foreground hover:bg-background disabled:opacity-50'
  return (
    <div className={compact ? 'space-y-1' : 'space-y-2'}>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Broadcast size={16} className="text-muted" />
        {!compact ? <span className="font-semibold text-foreground">{tr.title}</span> : null}
        {tag ? (
          <span className="font-mono text-foreground">{tagIdForDisplay(tag.epc)}</span>
        ) : !compact ? (
          <span className="text-muted">{tr.none}</span>
        ) : null}
        {canEdit && !reading ? (
          tag ? (
            <>
              <button type="button" className={btn} disabled={pending} onClick={() => { setMsg(null); setReading(true) }}>
                {tr.replace}
              </button>
              <button type="button" className={btn} disabled={pending} onClick={remove}>
                {tr.remove}
              </button>
            </>
          ) : (
            <button type="button" className={btn} disabled={pending} onClick={() => { setMsg(null); setReading(true) }}>
              {tr.link}
            </button>
          )
        ) : null}
      </div>
      {reading ? (
        <div className="flex flex-wrap items-center gap-2">
          <input
            {...reader.inputProps}
            autoFocus
            aria-label={tr.readNow}
            placeholder={pending ? tr.waiting : tr.readNow}
            disabled={pending}
            className="w-64 rounded-xl border border-border bg-card px-3 py-1.5 font-mono text-sm focus:border-blue focus:outline-none"
          />
          <button type="button" className={btn} onClick={() => { setReading(false); reader.reset(); setMsg(null) }}>
            {tr.cancel}
          </button>
          <p className="w-full text-xs text-muted">{tr.readHelp}</p>
        </div>
      ) : null}
      {msg ? <p className={`text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>{msg.text}</p> : null}
    </div>
  )
}
