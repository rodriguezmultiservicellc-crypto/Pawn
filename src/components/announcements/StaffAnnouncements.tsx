'use client'

import { createContext, useContext, useEffect, useRef, useState, useTransition, type ReactNode } from 'react'
import Link from 'next/link'
import { Bell, Check, X } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { shortDate } from '@/lib/format/money'
import { bannerPick, localized, type Announcement } from '@/lib/announcements/model'
import { markAnnouncementReadAction } from '@/app/(staff)/announcements/actions'
import { AnnouncementBody, PRIORITY_STYLE } from './AnnouncementView'
import { useShopTimeZone } from '@/lib/format/shop-time-context'

/**
 * Staff side of announcements (patches/0173). The bell (top bar) and the
 * banner (top of every page, also the /announcements page) read ONE
 * provider, so marking one read anywhere updates them all at once.
 */
type Ctx = { list: Announcement[]; read: Set<string>; markRead: (id: string) => void }
const AnnouncementsContext = createContext<Ctx>({ list: [], read: new Set(), markRead: () => {} })

export function AnnouncementsProvider({
  list,
  readIds,
  children,
}: {
  list: Announcement[]
  readIds: string[]
  children: ReactNode
}) {
  const [read, setRead] = useState(() => new Set(readIds))
  const [, start] = useTransition()
  function markRead(id: string) {
    setRead((prev) => new Set(prev).add(id))
    start(async () => {
      await markAnnouncementReadAction(id)
    })
  }
  return <AnnouncementsContext.Provider value={{ list, read, markRead }}>{children}</AnnouncementsContext.Provider>
}

export const useAnnouncements = () => useContext(AnnouncementsContext)

export function AnnouncementBell() {
  const timeZone = useShopTimeZone()
  const { list, read, markRead: onRead } = useAnnouncements()
  const { t, lang } = useI18n()
  const s = t.announcementsStaff
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const unread = list.filter((a) => !read.has(a.id)).length

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [open])

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={s.bell}
        title={s.bell}
        aria-expanded={open}
        className="relative inline-flex items-center rounded-xl border border-border bg-card px-2 py-1.5 text-text-secondary transition-colors hover:bg-background hover:text-foreground"
      >
        <Bell size={16} weight={unread ? 'fill' : 'regular'} />
        {unread > 0 ? (
          <span className="absolute -right-1.5 -top-1.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-danger px-1 text-[10px] font-bold text-white">
            {unread > 9 ? '9+' : unread}
          </span>
        ) : null}
      </button>
      {open ? (
        <div className="absolute right-0 z-50 mt-2 w-[360px] max-w-[90vw] overflow-hidden rounded-xl border border-border bg-card shadow-lg">
          <div className="flex items-center justify-between border-b border-border bg-background px-4 py-2.5">
            <span className="text-sm font-semibold text-foreground">{s.bell}</span>
            <Link href="/announcements" onClick={() => setOpen(false)} className="text-xs text-blue hover:underline">
              {s.seeAll}
            </Link>
          </div>
          <div className="max-h-[420px] overflow-y-auto">
            {list.length === 0 ? (
              <p className="px-4 py-8 text-center text-xs text-muted">{s.none}</p>
            ) : (
              <ul className="divide-y divide-border">
                {list.slice(0, 12).map((a) => {
                  const isRead = read.has(a.id)
                  const txt = localized(a, lang)
                  const PIcon = PRIORITY_STYLE[a.priority].icon
                  return (
                    <li key={a.id} className={`flex gap-2 px-4 py-3 ${isRead ? 'opacity-60' : ''}`}>
                      <PIcon size={14} className={`mt-0.5 shrink-0 ${PRIORITY_STYLE[a.priority].text}`} />
                      <div className="min-w-0 flex-1">
                        <AnnouncementBody
                          compact
                          priority={a.priority}
                          title={txt.title}
                          body={txt.body}
                          linkUrl={a.link_url}
                          linkLabel={txt.linkLabel}
                          fallbackLinkLabel={s.learnMore}
                        />
                        <p className="mt-1 text-[10px] text-muted">{shortDate(a.starts_at ?? a.created_at, timeZone)}</p>
                      </div>
                      {!isRead ? (
                        <button type="button" onClick={() => onRead(a.id)} title={s.markRead} aria-label={s.markRead} className="h-fit text-muted hover:text-foreground">
                          <Check size={14} />
                        </button>
                      ) : null}
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </div>
      ) : null}
    </div>
  )
}

export function AnnouncementBanner() {
  const { list, read, markRead: onRead } = useAnnouncements()
  const { t, lang } = useI18n()
  const s = t.announcementsStaff
  const unreadBanners = list.filter((a) => a.display_mode === 'banner' && !read.has(a.id))
  const current = bannerPick(unreadBanners)
  if (!current) return null
  const style = PRIORITY_STYLE[current.priority]
  const PIcon = style.icon
  const txt = localized(current, lang)
  const more = unreadBanners.length - 1

  return (
    <div className={`mb-4 flex items-start gap-3 rounded-xl border p-4 print:hidden ${style.box}`} role="status">
      <PIcon size={18} className={`mt-0.5 shrink-0 ${style.text}`} />
      <div className="min-w-0 flex-1">
        <AnnouncementBody
          priority={current.priority}
          title={txt.title}
          body={txt.body}
          linkUrl={current.link_url}
          linkLabel={txt.linkLabel}
          fallbackLinkLabel={s.learnMore}
        />
        {more > 0 ? (
          <Link href="/announcements" className="mt-2 inline-block text-[11px] text-muted underline">
            {s.more.replace('{n}', String(more))}
          </Link>
        ) : null}
      </div>
      <button type="button" onClick={() => onRead(current.id)} title={s.dismiss} aria-label={s.dismiss} className={`shrink-0 ${style.text} hover:opacity-70`}>
        <X size={16} />
      </button>
    </div>
  )
}
