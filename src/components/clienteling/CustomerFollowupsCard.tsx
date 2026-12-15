'use client'

import { ListChecks } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { OUTCOME_CUSTOMER_DELETED } from '@/lib/clienteling/followups'
import type { CustomerFollowups } from '@/lib/clienteling/followups-server'
import { AddFollowupForm } from './AddFollowupForm'
import { FollowupList } from './FollowupList'
import { useFollowupTitle } from './useFollowupTitle'

/** The customer's follow-ups on their Sales CRM page: open ones (anyone's), the add form, the last finished. */
export function CustomerFollowupsCard({
  customerId,
  userId,
  canManage,
  customerSalesperson,
  doNotContact,
  data,
  opportunities,
}: {
  customerId: string
  userId: string
  canManage: boolean
  customerSalesperson: string | null
  /** customer_preferences.no_followups: a warning line; it stops nothing. */
  doNotContact: boolean
  data: CustomerFollowups
  /** The customer's OPEN opportunities: a new follow-up may be about one. */
  opportunities: { id: string; title: string }[]
}) {
  const { t } = useI18n()
  const f = t.clienteling.followups
  const titleOf = useFollowupTitle()
  return (
    <section id="crm-followups" className="rounded-xl border border-border bg-card p-5">
      <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-navy">
        <ListChecks size={16} weight="bold" />
        {f.title}
      </h3>
      <div className="space-y-3">
        {doNotContact ? (
          <p className="rounded-md border border-warning/30 bg-warning/5 px-3 py-2 text-xs text-warning">{f.doNotContact}</p>
        ) : null}
        <FollowupList rows={data.open} userId={userId} canManage={canManage} staff={data.staff} today={data.today} showCustomer={false} empty={f.empty} />
        <AddFollowupForm
          customerId={customerId}
          userId={userId}
          canManage={canManage}
          customerSalesperson={customerSalesperson}
          staff={data.staff}
          today={data.today}
          opportunities={opportunities}
        />
        {data.recent.length > 0 ? (
          <details className="text-sm">
            <summary className="cursor-pointer text-xs font-semibold text-blue">{f.recent}</summary>
            <ul className="mt-2 space-y-1 text-xs text-text-secondary">
              {data.recent.map((r) => (
                <li key={r.id}>
                  <span className="font-mono">{r.due_on}</span> · {titleOf(r)} · {r.status === 'done' ? f.statusDone : f.statusDismissed}
                  {r.outcome ? ` · ${r.outcome === OUTCOME_CUSTOMER_DELETED ? f.outcomeCustomerDeleted : r.outcome}` : ''}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </div>
    </section>
  )
}
