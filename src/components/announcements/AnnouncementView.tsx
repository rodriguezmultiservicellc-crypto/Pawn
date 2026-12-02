'use client'

import type { Icon } from '@phosphor-icons/react'
import { ArrowRight, Info, Warning, WarningOctagon } from '@phosphor-icons/react'
import type { AnnouncementPriority } from '@/lib/announcements/model'

/**
 * How an announcement looks (patches/0173) — ONE place for the admin
 * preview, the staff banner, the bell and the archive. Priority colors are
 * status colors (info / warning / danger), never decoration.
 */
export const PRIORITY_STYLE: Record<AnnouncementPriority, { box: string; text: string; icon: Icon }> = {
  info: { box: 'border-info/30 bg-info/5', text: 'text-info', icon: Info },
  warning: { box: 'border-warning/40 bg-warning/5', text: 'text-warning', icon: Warning },
  urgent: { box: 'border-danger/40 bg-danger/5', text: 'text-danger', icon: WarningOctagon },
}

/** Title, message (line breaks kept) and the optional link. */
export function AnnouncementBody({
  priority,
  title,
  body,
  linkUrl,
  linkLabel,
  fallbackLinkLabel,
  compact,
}: {
  priority: AnnouncementPriority
  title: string
  body: string
  linkUrl: string | null
  linkLabel: string
  fallbackLinkLabel: string
  compact?: boolean
}) {
  const s = PRIORITY_STYLE[priority]
  const external = !!linkUrl && /^https?:\/\//i.test(linkUrl)
  return (
    <div className="min-w-0">
      <h3 className={`font-semibold ${compact ? 'text-[13px] text-foreground' : `text-sm ${s.text}`}`}>{title}</h3>
      {body ? (
        <p className={`mt-1 whitespace-pre-line text-text-secondary ${compact ? 'line-clamp-4 text-xs' : 'text-sm'}`}>{body}</p>
      ) : null}
      {linkUrl ? (
        <a
          href={linkUrl}
          {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
          className={`mt-1 inline-flex items-center gap-1 font-semibold hover:underline ${compact ? 'text-xs text-blue' : `text-sm ${s.text}`}`}
        >
          {linkLabel || fallbackLinkLabel} <ArrowRight size={12} weight="bold" />
        </a>
      ) : null}
    </div>
  )
}
