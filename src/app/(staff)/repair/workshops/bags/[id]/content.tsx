'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Printer } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { INPUT, LABEL, PRIMARY_BTN } from '@/lib/ui/ledger'
import { SendoutRow } from '@/components/repair/WorkshopPanel'
import type { BagView, SendoutView } from '@/lib/repair/sendout-server'

/** A bag's send-outs (patches/0333). Each one is received, changed or closed
 *  exactly as on its ticket; the search box finds one by SO-, ticket or
 *  envelope number (a scanner types into it). */
export default function BagContent({
  bag,
  sendouts,
  tenantId,
  today,
  canManage,
  justMade,
}: {
  bag: BagView
  sendouts: SendoutView[]
  tenantId: string
  today: string
  canManage: boolean
  justMade: boolean
}) {
  const { t } = useI18n()
  const b = t.sendout.bag
  const [query, setQuery] = useState('')
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return sendouts
    return sendouts.filter((s) => [s.number, s.ticketNumber, s.envelope ?? ''].some((v) => v.toLowerCase().includes(q)))
  }, [sendouts, query])
  const out = sendouts.filter((s) => s.status === 'out').length

  return (
    <div className="space-y-5">
      <Link href="/repair/workshops" className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
        <ArrowLeft size={14} weight="bold" />
        {t.nav.workshops}
      </Link>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-foreground">
            <span className="font-mono">{bag.number}</span> · {bag.vendor}
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            {bag.createdAt.slice(0, 10)} · {b.counts.replace('{out}', String(out)).replace('{n}', String(sendouts.length))}
          </p>
          {bag.notes ? <p className="mt-1 text-sm text-foreground">{bag.notes}</p> : null}
        </div>
        <a href={`/api/print/repair-bag/${bag.id}`} target="_blank" rel="noreferrer" className={PRIMARY_BTN}>
          <Printer size={16} weight="bold" />
          {b.printList}
        </a>
      </header>

      {justMade ? (
        <div role="status" className="rounded-xl border border-success/30 bg-success/5 px-4 py-3 text-sm text-foreground">
          {b.made}
        </div>
      ) : null}

      <label className="block max-w-md">
        <span className={`block ${LABEL}`}>{b.find}</span>
        <input type="search" autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder={b.findInBag} className={`${INPUT} mt-1`} />
      </label>

      <div className="space-y-3">
        {shown.map((s) => (
          <div key={s.id}>
            <Link href={`/repair/${s.ticketId}`} className="mb-1 inline-block font-mono text-sm font-bold text-blue hover:underline">
              {s.ticketNumber}
              {s.envelope ? ` · #${s.envelope}` : ''}
            </Link>
            <SendoutRow
              sendout={s}
              ticketId={s.ticketId}
              tenantId={tenantId}
              today={today}
              canManage={canManage}
              canSendAgain={false}
              onSendAgain={() => {}}
            />
          </div>
        ))}
      </div>
    </div>
  )
}
