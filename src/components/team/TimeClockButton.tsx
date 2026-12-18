'use client'

import Link from 'next/link'
import { Clock } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'

/** The header's Time clock button (patches/0330): opens /timeclock. */
export function TimeClockButton() {
  const { t } = useI18n()
  return (
    <Link
      href="/timeclock"
      aria-label={t.timeclock.headerButton}
      title={t.timeclock.headerButton}
      className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-2 py-1.5 text-sm font-semibold text-text-secondary transition-colors hover:bg-background hover:text-foreground sm:px-3"
    >
      <Clock size={16} weight="bold" />
    </Link>
  )
}
