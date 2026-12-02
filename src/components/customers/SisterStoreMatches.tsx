'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { ArrowsLeftRight, Storefront, Warning } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { bringCustomerOverAction, findSisterCustomersAction } from '@/app/(staff)/customers/sister-actions'
import type { SisterMatch } from '@/lib/customers/sister-store-server'

/**
 * The same person at a sister store (rule 51): who, where, and "Bring over"
 * (a COPY of identity + ID). A banned flag at the other store is SHOWN, never
 * copied. When this store already has the person the clerk opens that record
 * or brings the copy over anyway. ONE component for the customer picker's
 * scan and New customer.
 */
export function SisterStoreMatches({
  matches,
  via,
  onBrought,
}: {
  matches: SisterMatch[]
  via: 'scan' | 'lookup'
  /** The new customer at this store. */
  onBrought: (customer: { id: string; label: string }) => void
}) {
  const { t } = useI18n()
  const s = t.sisterStore
  const [busy, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [dup, setDup] = useState<{ match: SisterMatch; existingId: string } | null>(null)

  function bring(m: SisterMatch, force = false) {
    setError(null)
    start(async () => {
      const res = await bringCustomerOverAction({ sourceTenantId: m.storeId, sourceCustomerId: m.customerId, via, force })
      if (res.ok) {
        setDup(null)
        onBrought({ id: res.customerId, label: m.name })
        return
      }
      if (res.error === 'duplicate') {
        setDup({ match: m, existingId: res.existingId })
        return
      }
      setError(s.errors[res.error])
    })
  }

  if (!matches.length) return null
  return (
    <div className="space-y-2 rounded-xl border border-info/30 bg-info/5 p-3">
      <p className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
        <Storefront size={16} className="text-info" /> {s.foundTitle}
      </p>
      <ul className="space-y-2">
        {matches.map((m) => (
          <li key={m.customerId} className="rounded-lg border border-border bg-card p-3 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-semibold text-foreground">{m.name}</div>
                <div className="text-xs text-muted">
                  {s.atStore.replace('{store}', m.storeName)}
                  {m.dateOfBirth ? ` · ${s.dob} ${m.dateOfBirth}` : ''}
                  {m.idTail ? ` · ${s.id} ${m.idTail}${m.idState ? ` (${m.idState})` : ''}` : ''}
                </div>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => bring(m)}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-gold px-3 py-1.5 text-xs font-bold text-navy hover:bg-gold-2 disabled:opacity-50"
              >
                <ArrowsLeftRight size={14} weight="bold" /> {busy ? s.bringing : s.bring}
              </button>
            </div>
            {m.banned ? (
              <p className="mt-2 flex items-start gap-1.5 rounded-md bg-danger/5 px-2 py-1.5 text-xs font-semibold text-danger">
                <Warning size={14} className="mt-0.5 shrink-0" />
                {s.bannedThere.replace('{store}', m.storeName)}
                {m.bannedReason ? ` — ${m.bannedReason}` : ''}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
      <p className="text-[11px] text-muted">{s.whatCopies}</p>
      {dup ? (
        <div className="rounded-lg border border-warning/40 bg-warning/5 p-2 text-xs text-foreground">
          <p>{s.alreadyHere}</p>
          <div className="mt-1.5 flex flex-wrap gap-2">
            <Link href={`/customers/${dup.existingId}`} className="font-semibold text-blue hover:underline">
              {s.openExisting}
            </Link>
            <button type="button" disabled={busy} onClick={() => bring(dup.match, true)} className="font-semibold text-text-secondary hover:underline disabled:opacity-50">
              {s.bringAnyway}
            </button>
          </div>
        </div>
      ) : null}
      {error ? <p className="text-xs text-danger">{error}</p> : null}
    </div>
  )
}

/** "Find in my other stores" for New customer, without a scanner: ID number, or name + birth date. */
export function SisterStoreLookup({ onBrought }: { onBrought: (customer: { id: string; label: string }) => void }) {
  const { t } = useI18n()
  const s = t.sisterStore
  const [q, setQ] = useState({ idNumber: '', firstName: '', lastName: '', dob: '' })
  const [matches, setMatches] = useState<SisterMatch[] | null>(null)
  const [busy, start] = useTransition()
  const input = 'w-full rounded-xl border border-border bg-card px-3 py-2 text-sm focus:border-blue focus:outline-none'

  return (
    <details className="rounded-xl border border-border bg-card p-3">
      <summary className="cursor-pointer text-sm font-semibold text-foreground">{s.lookupTitle}</summary>
      <p className="mt-1 text-xs text-muted">{s.lookupHint}</p>
      <form
        className="mt-3 grid gap-2 sm:grid-cols-5"
        onSubmit={(e) => {
          e.preventDefault()
          start(async () => setMatches(await findSisterCustomersAction(q)))
        }}
      >
        <input aria-label={s.idNumber} placeholder={s.idNumber} value={q.idNumber} onChange={(e) => setQ({ ...q, idNumber: e.target.value })} className={input} />
        <input aria-label={s.firstName} placeholder={s.firstName} value={q.firstName} onChange={(e) => setQ({ ...q, firstName: e.target.value })} className={input} />
        <input aria-label={s.lastName} placeholder={s.lastName} value={q.lastName} onChange={(e) => setQ({ ...q, lastName: e.target.value })} className={input} />
        <input aria-label={s.dob} type="date" value={q.dob} onChange={(e) => setQ({ ...q, dob: e.target.value })} className={input} />
        <button type="submit" disabled={busy} className="rounded-xl border border-border bg-background px-3 py-2 text-sm font-semibold text-foreground hover:bg-card disabled:opacity-50">
          {busy ? s.searching : s.search}
        </button>
      </form>
      {matches !== null ? (
        <div className="mt-3">
          {matches.length ? <SisterStoreMatches matches={matches} via="lookup" onBrought={onBrought} /> : <p className="text-xs text-muted">{s.noneFound}</p>}
        </div>
      ) : null}
    </details>
  )
}
