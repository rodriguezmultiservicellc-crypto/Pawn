'use client'

import { Megaphone } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { shortDate } from '@/lib/format/money'
import { localized } from '@/lib/announcements/model'
import { useAnnouncements } from '@/components/announcements/StaffAnnouncements'
import { AnnouncementBody, PRIORITY_STYLE } from '@/components/announcements/AnnouncementView'
import { useShopTimeZone } from '@/lib/format/shop-time-context'

export default function AnnouncementsArchive() {
  const timeZone = useShopTimeZone()
  const { t, lang } = useI18n()
  const s = t.announcementsStaff
  const { list, read, markRead } = useAnnouncements()

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <header>
        <h1 className="font-display text-2xl font-bold text-foreground">{s.pageTitle}</h1>
        <p className="mt-1 text-sm text-muted">{s.pageSubtitle}</p>
      </header>
      {list.length === 0 ? (
        <div className="rounded-xl border border-border bg-card p-10 text-center">
          <Megaphone size={36} className="mx-auto mb-3 text-muted" />
          <p className="text-sm text-muted">{s.none}</p>
        </div>
      ) : (
        <ul className="space-y-3">
          {list.map((a) => {
            const isRead = read.has(a.id)
            const style = PRIORITY_STYLE[a.priority]
            const PIcon = style.icon
            const txt = localized(a, lang)
            return (
              <li key={a.id} className={`flex items-start gap-3 rounded-xl border p-4 ${style.box}`}>
                <PIcon size={18} className={`mt-0.5 shrink-0 ${style.text}`} />
                <div className="min-w-0 flex-1">
                  <AnnouncementBody
                    priority={a.priority}
                    title={txt.title}
                    body={txt.body}
                    linkUrl={a.link_url}
                    linkLabel={txt.linkLabel}
                    fallbackLinkLabel={s.learnMore}
                  />
                  <p className="mt-2 text-xs text-muted">{shortDate(a.starts_at ?? a.created_at, timeZone)}</p>
                </div>
                {isRead ? (
                  <span className="shrink-0 rounded-md bg-card px-2 py-0.5 text-[11px] font-semibold text-muted">{s.read}</span>
                ) : (
                  <button
                    type="button"
                    onClick={() => markRead(a.id)}
                    className="shrink-0 rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-semibold text-text-secondary hover:text-foreground"
                  >
                    {s.markRead}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
