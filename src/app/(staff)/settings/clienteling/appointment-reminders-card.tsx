'use client'

import { useState, useTransition } from 'react'
import { CalendarCheck } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { setAppointmentRemindersAction } from './actions'

/** Settings → Sales CRM: the day-before appointment reminder on / off (patches/0327). */
export function AppointmentRemindersCard({ on }: { on: boolean | null }) {
  const { t } = useI18n()
  const x = t.calendar.settings
  const [value, setValue] = useState(on)
  const [error, setError] = useState(false)
  const [pending, start] = useTransition()

  function toggle(next: boolean) {
    setError(false)
    start(async () => {
      const r = await setAppointmentRemindersAction({ on: next })
      if (r.ok) setValue(next)
      else setError(true)
    })
  }

  return (
    <section className="rounded-xl border border-border bg-card p-5">
      <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold text-navy">
        <CalendarCheck size={16} weight="bold" />
        {x.title}
      </h2>
      <p className="mb-3 text-sm text-muted">{x.help}</p>
      {value === null ? (
        <p className="text-sm text-danger">{x.notRead}</p>
      ) : (
        <label className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <input type="checkbox" checked={value} disabled={pending} onChange={(e) => toggle(e.target.checked)} className="h-4 w-4" />
          {x.label}
        </label>
      )}
      {error ? <p className="mt-2 text-sm text-danger">{x.failed}</p> : null}
    </section>
  )
}
