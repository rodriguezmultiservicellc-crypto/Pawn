'use client'

import { useEffect, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'
import { ArrowClockwise } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'

const BUILT = process.env.NEXT_PUBLIC_APP_VERSION ?? 'dev'
const CHECK_MS = 5 * 60 * 1000

/**
 * A tab left open keeps running the version it loaded — on Vercel even its
 * server calls go to that old version — so a fix never reaches a counter
 * that sits on New sale all day (Eddy, 2026-12-08). This asks /api/version
 * every 5 minutes and when the window comes back; once a newer version is
 * live it shows "Reload now" and loads the new version on the next page
 * change. It never reloads by itself in the middle of a page (a cart, a
 * ticket being written).
 */
export function UpdateWatcher() {
  const { t } = useI18n()
  const pathname = usePathname()
  const [stale, setStale] = useState(false)
  const firstPath = useRef(pathname)

  useEffect(() => {
    if (BUILT === 'dev') return
    let stop = false
    const check = async () => {
      if (stop || document.visibilityState === 'hidden') return
      try {
        // No cookies: nothing may pin this request to the tab's old version.
        const r = await fetch('/api/version', { cache: 'no-store', credentials: 'omit' })
        if (!r.ok) return
        const { version } = (await r.json()) as { version?: string }
        if (!stop && version && version !== 'dev' && version !== BUILT) setStale(true)
      } catch {
        // Offline: try again later.
      }
    }
    const id = setInterval(check, CHECK_MS)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void check()
    }
    window.addEventListener('focus', onVisible)
    document.addEventListener('visibilitychange', onVisible)
    void check()
    return () => {
      stop = true
      clearInterval(id)
      window.removeEventListener('focus', onVisible)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  // Moving to another page is a safe moment: load it from the new version.
  useEffect(() => {
    if (stale && pathname !== firstPath.current) window.location.reload()
    firstPath.current = pathname
  }, [pathname, stale])

  if (!stale) return null
  return (
    <div
      role="status"
      className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-info/40 bg-info/5 px-4 py-2 text-sm text-foreground"
    >
      <span className="flex-1">{t.common.updateReady}</span>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="inline-flex h-9 items-center gap-1.5 rounded-md bg-gold px-3 text-sm font-bold text-navy hover:bg-gold-2"
      >
        <ArrowClockwise size={14} weight="bold" />
        {t.common.updateReload}
      </button>
    </div>
  )
}
