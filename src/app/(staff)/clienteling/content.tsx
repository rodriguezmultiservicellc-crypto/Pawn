'use client'

import Link from 'next/link'
import { useI18n } from '@/lib/i18n/context'
import { FollowupList } from '@/components/clienteling/FollowupList'
import type { FollowupView, MyDay } from '@/lib/clienteling/followups-server'
import type { OpportunityView } from '@/lib/clienteling/opportunities-server'

export default function MyDayContent({
  day,
  needsStep,
  userId,
  canManage,
}: {
  day: MyDay
  /** This person's open opportunities with no open follow-up about them. */
  needsStep: OpportunityView[]
  userId: string
  canManage: boolean
}) {
  const { t } = useI18n()
  const m = t.clienteling.myDay
  const b = day.buckets
  const nothing = b.overdue.length + b.today.length + b.comingUp.length + b.unassigned.length + needsStep.length === 0

  const section = (title: string, rows: FollowupView[], tone: 'danger' | 'plain' = 'plain') =>
    rows.length > 0 ? (
      <section className="space-y-2">
        <h2 className={`text-sm font-semibold ${tone === 'danger' ? 'text-danger' : 'text-navy'}`}>
          {title} <span className="font-mono text-xs text-muted">{rows.length}</span>
        </h2>
        <FollowupList rows={rows} userId={userId} canManage={canManage} staff={day.staff} today={day.today} showCustomer />
      </section>
    ) : null

  // "Coming up" starts closed: the day's work is what is overdue and due today.
  const comingUp =
    b.comingUp.length > 0 ? (
      <details>
        <summary className="cursor-pointer">
          <h2 className="inline text-sm font-semibold text-navy">
            {m.comingUp} <span className="font-mono text-xs text-muted">{b.comingUp.length}</span>
          </h2>
        </summary>
        <div className="mt-2">
          <FollowupList rows={b.comingUp} userId={userId} canManage={canManage} staff={day.staff} today={day.today} showCustomer />
        </div>
      </details>
    ) : null

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold">{m.title}</h1>
        <p className="text-sm text-text-secondary">{m.subtitle.replace('{date}', day.today)}</p>
      </div>
      {nothing ? <p className="rounded-xl border border-border bg-card p-5 text-sm text-muted">{m.allClear}</p> : null}
      {section(m.overdue, b.overdue, 'danger')}
      {section(m.today, b.today)}
      {comingUp}
      {section(m.unassigned, b.unassigned)}
      {needsStep.length > 0 ? (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-navy">
            {m.needsStep} <span className="font-mono text-xs text-muted">{needsStep.length}</span>
          </h2>
          <p className="text-xs text-muted">{m.needsStepHelp}</p>
          <ul className="divide-y divide-border rounded-xl border border-border bg-card">
            {needsStep.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
                <span>
                  <Link href={`/customers/${o.customer_id}/sales-crm`} className="font-semibold text-blue hover:underline">
                    {o.customer_name}
                  </Link>{' '}
                  · {o.title} · <span className="text-text-secondary">{t.clienteling.opportunities.stages[o.stage]}</span>
                </span>
                <Link
                  href={`/customers/${o.customer_id}/sales-crm#crm-followups`}
                  className="rounded-md border border-border bg-card px-2.5 py-1.5 text-xs text-foreground hover:bg-background"
                >
                  {m.planStep}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}
