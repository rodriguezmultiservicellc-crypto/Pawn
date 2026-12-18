'use client'

import { useI18n } from '@/lib/i18n/context'
import type { CampaignStatus, PausedReason } from '@/lib/campaigns/model'

const CLASS: Record<CampaignStatus, string> = {
  draft: 'bg-border text-foreground',
  queued: 'bg-info/10 text-info',
  sending: 'bg-info/10 text-info',
  paused: 'bg-warning/15 text-foreground',
  done: 'bg-success/10 text-success',
  stopped: 'bg-background text-muted',
}

/** A campaign's status as a badge; a paused one says why. */
export function CampaignStatusBadge({ status, paused }: { status: CampaignStatus; paused: PausedReason | null }) {
  const { t } = useI18n()
  const c = t.textCampaigns
  return (
    <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${CLASS[status]}`}>
      {status === 'paused' && paused ? c.pausedBecause[paused] : c.statuses[status]}
    </span>
  )
}
