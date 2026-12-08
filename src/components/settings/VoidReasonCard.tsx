'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Prohibit } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { setVoidReasonRequiredAction } from '@/app/(staff)/settings/general/void-reason-actions'

/**
 * Settings > General: "Voids need a reason" (patches/0208; Eddy,
 * 2026-12-08). On = every void, cancel and delete asks why, except for the
 * people given "Void without a reason" on Settings > Roles / Team.
 */
export function VoidReasonCard({ required }: { required: boolean }) {
  const { t } = useI18n()
  const v = t.voidReason
  const router = useRouter()
  const [on, setOn] = useState(required)
  const [failed, setFailed] = useState(false)
  const [busy, start] = useTransition()

  function toggle() {
    setFailed(false)
    start(async () => {
      const res = await setVoidReasonRequiredAction(!on)
      if (!res.ok) {
        setFailed(true)
        return
      }
      setOn(!on)
      router.refresh()
    })
  }

  return (
    <section id="void-reason" className="scroll-mt-24 rounded-xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <h2 className="flex items-center gap-2 text-base font-bold text-foreground">
            <Prohibit size={18} className="text-navy" /> {v.title}
          </h2>
          <p className="mt-1 text-sm text-text-secondary">{on ? v.bodyOn : v.bodyOff}</p>
        </div>
        <div className="flex items-center gap-3">
          <span className={`rounded-md px-2 py-1 text-xs font-semibold ${on ? 'bg-success/10 text-success' : 'bg-background text-muted'}`}>
            {on ? v.on : v.off}
          </span>
          <button
            type="button"
            onClick={toggle}
            disabled={busy}
            className="rounded-xl bg-gold px-3 py-1.5 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50"
          >
            {on ? v.turnOff : v.turnOn}
          </button>
        </div>
      </div>
      {failed ? <p className="mt-2 text-xs text-danger">{v.saveFailed}</p> : null}
    </section>
  )
}
