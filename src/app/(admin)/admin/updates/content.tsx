'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Storefront } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { ADMIN_UPDATES } from '@/lib/admin/admin-updates'
import { setAdminUpdatePushedAction } from './actions'

/**
 * Admin > Admin updates: the admin-side changes, newest first (ADMIN_UPDATES).
 * "Show to stores too" also puts an update on every store's What's new.
 * `pushed` null = which ones are shown could not be read (no buttons).
 */
export default function AdminUpdatesContent({ pushed }: { pushed: Array<{ id: string; day: string }> | null }) {
  const { t, lang } = useI18n()
  const u = t.adminUpdates
  const router = useRouter()
  const [pending, start] = useTransition()
  const [failed, setFailed] = useState<string | null>(null)
  const shownOn = new Map((pushed ?? []).map((p) => [p.id, p.day]))

  const toggle = (id: string, on: boolean) => {
    if (!window.confirm(on ? u.pushConfirm : u.unpushConfirm)) return
    setFailed(null)
    start(async () => {
      const r = await setAdminUpdatePushedAction(id, on)
      if (!r.ok) setFailed(id)
      router.refresh()
    })
  }

  return (
    <div className="max-w-3xl space-y-6">
      <header>
        <h1 className="font-display text-2xl font-bold text-foreground">{u.title}</h1>
        <p className="mt-1 text-sm text-muted">{u.subtitle}</p>
      </header>
      {pushed === null ? <p className="text-sm text-danger">{u.pushedUnread}</p> : null}
      {ADMIN_UPDATES.length === 0 ? <p className="text-sm text-muted">{u.none}</p> : null}
      <ol className="space-y-3">
        {ADMIN_UPDATES.map((e) => {
          const text = lang === 'es' ? e.es : e.en
          const day = shownOn.get(e.id)
          return (
            <li key={e.id} className="rounded-xl border border-border bg-card p-4">
              <div className="flex flex-wrap items-baseline gap-3">
                <h2 className="text-base font-semibold text-foreground">{text.title}</h2>
                <span className="ml-auto font-mono text-xs text-muted">{e.date}</span>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-foreground">{text.body}</p>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                {e.href ? (
                  <Link href={e.href} className="text-sm font-semibold text-blue hover:underline">
                    {u.open} →
                  </Link>
                ) : null}
                {pushed !== null ? (
                  day ? (
                    <>
                      <span className="inline-flex items-center gap-1 rounded-full bg-success/10 px-2.5 py-1 text-xs font-semibold text-success">
                        <Storefront size={14} weight="fill" /> {u.shownSince.replace('{date}', day)}
                      </span>
                      <button
                        type="button"
                        className="text-xs font-semibold text-muted hover:text-danger disabled:opacity-50"
                        disabled={pending}
                        onClick={() => toggle(e.id, false)}
                      >
                        {u.unpush}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="ml-auto inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-1.5 text-sm font-semibold text-foreground hover:bg-background disabled:opacity-50"
                      disabled={pending}
                      onClick={() => toggle(e.id, true)}
                    >
                      <Storefront size={16} /> {u.push}
                    </button>
                  )
                ) : null}
              </div>
              {failed === e.id ? <p className="mt-2 text-sm text-danger">{u.pushFailed}</p> : null}
            </li>
          )
        })}
      </ol>
    </div>
  )
}
