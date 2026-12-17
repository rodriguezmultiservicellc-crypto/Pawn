'use client'

import Link from 'next/link'
import { Warning } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import type { CancelCountdown } from '@/lib/saas/cancel-countdown'

/**
 * On the dashboard of a store that cancelled its Sol subscription (Eddy,
 * 2026-12-17): how many days are left before the program stops, every day,
 * with the way back. Shown to the owner / chain admin (the people who can
 * keep the subscription on Billing).
 */
export function CancelCountdownBanner({ countdown }: { countdown: CancelCountdown }) {
  const { t, lang } = useI18n()
  const b = t.cancelCountdown
  const date = new Intl.DateTimeFormat(lang === 'es' ? 'es-US' : 'en-US', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' }).format(
    new Date(`${countdown.endDay}T12:00:00Z`),
  )
  const n = countdown.daysLeft
  const headline = n === 0 ? b.today : n === 1 ? b.oneDay : b.days.replace('{n}', String(n))
  return (
    <div role="alert" className="rounded-xl border border-danger/40 bg-danger/10 p-4 text-foreground">
      <div className="flex flex-wrap items-start gap-3">
        <Warning size={22} weight="fill" className="mt-0.5 text-danger" />
        <div className="min-w-0 flex-1">
          <p className="text-base font-bold">{headline}</p>
          <p className="mt-1 text-sm">{b.body.replace('{date}', date)}</p>
        </div>
        <Link href="/billing" className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy hover:bg-gold-2">
          {b.keep}
        </Link>
      </div>
    </div>
  )
}
