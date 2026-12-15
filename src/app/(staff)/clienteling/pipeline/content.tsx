'use client'

import Link from 'next/link'
import { useI18n } from '@/lib/i18n/context'
import { formatMoney } from '@/lib/format/money'
import { CLOSED_LIST_MAX, OPP_KINDS, pipelineColumns } from '@/lib/clienteling/opportunities'
import type { OpportunityView } from '@/lib/clienteling/opportunities-server'
import type { StaffOption } from '@/lib/clienteling/server'
import { OpportunityCard } from '@/components/clienteling/OpportunityCard'

type Show = 'open' | 'won' | 'lost'

const pill = (on: boolean) =>
  `rounded-md border px-3 py-1.5 text-xs ${on ? 'border-navy bg-navy text-white' : 'border-border bg-card text-foreground hover:bg-background'}`

export default function PipelineContent({
  rows,
  staff,
  userId,
  canManage,
  show,
  who,
  kind,
  capped,
}: {
  rows: OpportunityView[]
  staff: StaffOption[]
  userId: string
  canManage: boolean
  show: Show
  who: 'mine' | 'all'
  kind: string
  /** The won / lost list stopped at CLOSED_LIST_MAX. */
  capped: boolean
}) {
  const { t } = useI18n()
  const p = t.clienteling.opportunities
  const m = t.clienteling.pipeline
  /** The page's address with one thing changed. */
  const href = (next: { show?: Show; who?: 'mine' | 'all'; kind?: string }) => {
    const q = new URLSearchParams()
    const s = next.show ?? show
    const w = next.who ?? who
    const k = next.kind ?? kind
    if (s !== 'open') q.set('show', s)
    if (w === 'all') q.set('who', 'all')
    if (k !== '') q.set('kind', k)
    const text = q.toString()
    return text === '' ? '/clienteling/pipeline' : `/clienteling/pipeline?${text}`
  }
  const columns = show === 'open' ? pipelineColumns(rows) : []

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold">{m.title}</h1>
        <p className="text-sm text-text-secondary">{m.subtitle}</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {(['open', 'won', 'lost'] as const).map((s) => (
          <Link key={s} href={href({ show: s })} className={pill(show === s)}>
            {s === 'open' ? m.showOpen : s === 'won' ? m.showWon : m.showLost}
          </Link>
        ))}
        {canManage ? (
          <>
            <span className="mx-1 h-5 w-px bg-border" />
            <Link href={href({ who: 'mine' })} className={pill(who === 'mine')}>
              {m.mine}
            </Link>
            <Link href={href({ who: 'all' })} className={pill(who === 'all')}>
              {m.everyone}
            </Link>
          </>
        ) : null}
        <span className="mx-1 h-5 w-px bg-border" />
        <Link href={href({ kind: '' })} className={pill(kind === '')}>
          {m.allKinds}
        </Link>
        {OPP_KINDS.map((k) => (
          <Link key={k} href={href({ kind: k })} className={pill(kind === k)}>
            {p.kinds[k]}
          </Link>
        ))}
      </div>

      {show === 'open' ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {columns.map((col) => (
            <section key={col.stage} className="rounded-xl border border-border bg-card">
              <h2 className="flex items-baseline justify-between gap-2 border-b border-border px-3 py-2 text-sm font-semibold text-navy">
                <span>
                  {p.stages[col.stage]} <span className="font-mono text-xs text-muted">{col.count}</span>
                </span>
                {/* Added in whole cents (pipelineColumns); shown in dollars. */}
                <span className="font-mono text-xs text-text-secondary">{formatMoney(col.valueCents / 100)}</span>
              </h2>
              {col.rows.length > 0 ? (
                <ul className="divide-y divide-border">
                  {col.rows.map((o) => (
                    <OpportunityCard key={o.id} o={o} userId={userId} canManage={canManage} staff={staff} showCustomer showStage={false} />
                  ))}
                </ul>
              ) : (
                <p className="p-3 text-sm text-muted">{m.emptyColumn}</p>
              )}
            </section>
          ))}
        </div>
      ) : rows.length > 0 ? (
        <div className="space-y-2">
          <ul className="divide-y divide-border rounded-xl border border-border bg-card">
            {rows.map((o) => (
              <OpportunityCard key={o.id} o={o} userId={userId} canManage={canManage} staff={staff} showCustomer showStage={false} />
            ))}
          </ul>
          {capped ? <p className="text-xs text-muted">{m.closedShowing.replace('{n}', String(CLOSED_LIST_MAX))}</p> : null}
        </div>
      ) : (
        <p className="rounded-xl border border-border bg-card p-5 text-sm text-muted">{m.emptyClosed}</p>
      )}
    </div>
  )
}
