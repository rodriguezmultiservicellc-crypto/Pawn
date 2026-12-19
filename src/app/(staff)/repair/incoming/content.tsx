'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useI18n } from '@/lib/i18n/context'
import { OUTLINE_BTN } from '@/lib/ui/ledger'
import { formatMoney } from '@/lib/format/money'
import type { IncomingJob, IncomingStore } from '@/lib/repair/partners-server'
import { setPartnerPausedAction } from '../partner-actions'
import { usePartnerError } from '@/components/repair/partner-error'

export default function IncomingContent({ stores, jobs, canPause }: { stores: IncomingStore[]; jobs: IncomingJob[]; canPause: boolean }) {
  const { t } = useI18n()
  const x = t.repairPartners.incoming
  const badges = t.repair.statusBadges as Record<string, string>

  return (
    <div className="space-y-5">
      <header>
        <Link href="/repair" className="text-sm font-semibold text-blue hover:underline">
          {t.repair.backToList}
        </Link>
        <h1 className="mt-1 font-display text-2xl font-bold text-foreground">{x.title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-text-secondary">{x.subtitle}</p>
      </header>

      <section className="rounded-xl border border-border bg-card p-4">
        <h2 className="font-semibold text-foreground">{x.storesTitle}</h2>
        {stores.length === 0 ? (
          <p className="mt-2 text-sm text-text-secondary">{x.noStores}</p>
        ) : (
          <ul className="mt-2 divide-y divide-border">
            {stores.map((s) => (
              <StoreRow key={s.partnershipId} store={s} canPause={canPause} />
            ))}
          </ul>
        )}
      </section>

      <section className="overflow-x-auto rounded-xl border border-border bg-card">
        <h2 className="px-4 pt-3 font-semibold text-foreground">{x.jobsTitle}</h2>
        {jobs.length === 0 ? (
          <p className="px-4 py-3 text-sm text-text-secondary">{x.noJobs}</p>
        ) : (
          <table className="mt-2 w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-text-secondary">
                <th className="px-4 py-2 font-semibold">{x.colTicket}</th>
                <th className="px-4 py-2 font-semibold">{x.colStore}</th>
                <th className="px-4 py-2 font-semibold">{x.colStatus}</th>
                <th className="px-4 py-2 font-semibold">{x.colPromised}</th>
                <th className="px-4 py-2 text-right font-semibold">{x.colQuote}</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((j) => (
                <tr key={j.ticketId} className="border-b border-border last:border-0">
                  <td className="px-4 py-2">
                    <Link href={`/repair/${j.ticketId}`} className="font-mono font-semibold text-blue hover:underline">
                      {j.ticketNumber}
                    </Link>
                  </td>
                  <td className="px-4 py-2">
                    {j.store}
                    {j.storeTicket ? <span className="ml-1 font-mono text-text-secondary">({j.storeTicket})</span> : null}
                  </td>
                  <td className="px-4 py-2">{badges[j.status] ?? j.status}</td>
                  <td className="px-4 py-2 font-mono">{j.promisedDate ?? '—'}</td>
                  <td className="px-4 py-2 text-right font-mono">{j.quote != null ? formatMoney(j.quote) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  )
}

function StoreRow({ store: s, canPause }: { store: IncomingStore; canPause: boolean }) {
  const { t } = useI18n()
  const x = t.repairPartners.incoming
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const paused = s.pausedAt != null
  const partnerError = usePartnerError()

  function toggle() {
    setError(null)
    start(async () => {
      const r = await setPartnerPausedAction(s.partnershipId, !paused)
      if (!r.ok) return setError(partnerError(r.error))
      router.refresh()
    })
  }

  return (
    <li className="flex flex-wrap items-center gap-3 py-2">
      <span className="font-semibold text-foreground">{s.store}</span>
      <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${paused ? 'bg-warning/10 text-warning' : 'bg-success/10 text-success'}`}>
        {paused ? x.paused : x.taking}
      </span>
      <span className="text-sm text-text-secondary">{x.since.replace('{d}', s.since.slice(0, 10))}</span>
      {canPause ? (
        <button type="button" disabled={pending} onClick={toggle} className={`${OUTLINE_BTN} ml-auto h-9 px-3`}>
          {paused ? x.resume : x.pause}
        </button>
      ) : null}
      {error ? <span className="w-full text-sm text-danger">{error}</span> : null}
    </li>
  )
}
