'use client'

import { useI18n } from '@/lib/i18n/context'
import { FollowupList } from '@/components/clienteling/FollowupList'
import type { FollowupView, MyDay } from '@/lib/clienteling/followups-server'

export default function MyDayContent({ day, userId, canManage }: { day: MyDay; userId: string; canManage: boolean }) {
  const { t } = useI18n()
  const m = t.clienteling.myDay
  const b = day.buckets
  const nothing = b.overdue.length + b.today.length + b.comingUp.length + b.unassigned.length === 0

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
    </div>
  )
}
