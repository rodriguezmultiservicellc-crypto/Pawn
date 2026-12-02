'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowsLeftRight } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { setSisterSharingAction } from '@/app/(staff)/customers/sister-actions'
import type { ChainSisterStore } from '@/lib/customers/sister-store-server'

/**
 * Settings > General: "Share customers with my other stores" (rule 51,
 * patches/0174). Shown only at a chain branch that has other branches; lists them
 * and whether each one shares too (both must).
 */
export function SisterSharingCard({ sharing, stores }: { sharing: boolean; stores: ChainSisterStore[] }) {
  const { t } = useI18n()
  const s = t.sisterStore
  const router = useRouter()
  const [on, setOn] = useState(sharing)
  const [failed, setFailed] = useState(false)
  const [busy, start] = useTransition()

  function toggle() {
    setFailed(false)
    start(async () => {
      const res = await setSisterSharingAction(!on)
      if (!res.ok) {
        setFailed(true)
        return
      }
      setOn(!on)
      router.refresh()
    })
  }

  return (
    <section className="rounded-xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <h2 className="flex items-center gap-2 text-base font-bold text-foreground">
            <ArrowsLeftRight size={18} className="text-navy" /> {s.settingsTitle}
          </h2>
          <p className="mt-1 text-sm text-text-secondary">{s.settingsBody}</p>
        </div>
        <div className="flex items-center gap-3">
          <span className={`rounded-md px-2 py-1 text-xs font-semibold ${on ? 'bg-success/10 text-success' : 'bg-background text-muted'}`}>
            {on ? s.settingsOn : s.settingsOff}
          </span>
          <button
            type="button"
            onClick={toggle}
            disabled={busy}
            className="rounded-xl bg-gold px-3 py-1.5 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50"
          >
            {on ? s.turnOff : s.turnOn}
          </button>
        </div>
      </div>
      <div className="mt-3 text-sm">
        <span className="text-xs font-semibold uppercase tracking-wide text-muted">{s.otherStores}</span>
        {stores.length ? (
          <ul className="mt-1 flex flex-wrap gap-2">
            {stores.map((st) => (
              <li key={st.id} className="rounded-lg border border-border bg-background px-2 py-1 text-xs">
                {st.name} · <span className={st.sharing ? 'text-success' : 'text-muted'}>{st.sharing ? s.storeSharing : s.storeNotSharing}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-xs text-muted">{s.noOtherStores}</p>
        )}
      </div>
      {failed ? <p className="mt-2 text-xs text-danger">{s.errors.save_failed}</p> : null}
    </section>
  )
}
