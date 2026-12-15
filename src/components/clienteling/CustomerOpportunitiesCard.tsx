'use client'

import { useState } from 'react'
import { Plus, Target } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import type { CustomerOpportunities } from '@/lib/clienteling/opportunities-server'
import { OpportunityCard } from './OpportunityCard'
import { OpportunityForm } from './OpportunityForm'

/** The customer's opportunities on their Sales CRM page: open ones (anyone's), the add form, the last won or lost. */
export function CustomerOpportunitiesCard({
  customerId,
  userId,
  canManage,
  customerSalesperson,
  data,
}: {
  customerId: string
  userId: string
  canManage: boolean
  customerSalesperson: string | null
  data: CustomerOpportunities
}) {
  const { t } = useI18n()
  const p = t.clienteling.opportunities
  const [adding, setAdding] = useState(false)
  return (
    <section id="crm-opportunities" className="rounded-xl border border-border bg-card p-5">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-navy">
        <Target size={16} weight="bold" />
        {p.title}
      </h3>
      <p className="mb-3 text-xs text-muted">{p.help}</p>
      <div className="space-y-3">
        {data.open.length > 0 ? (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {data.open.map((o) => (
              <OpportunityCard key={o.id} o={o} userId={userId} canManage={canManage} staff={data.staff} showCustomer={false} showStage />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">{p.empty}</p>
        )}
        {adding ? (
          <OpportunityForm
            customerId={customerId}
            userId={userId}
            canManage={canManage}
            customerSalesperson={customerSalesperson}
            staff={data.staff}
            editing={null}
            onDone={() => setAdding(false)}
          />
        ) : (
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground hover:bg-background"
            onClick={() => setAdding(true)}
          >
            <Plus size={14} weight="bold" />
            {p.add}
          </button>
        )}
        {data.recent.length > 0 ? (
          <details className="text-sm">
            <summary className="cursor-pointer text-xs font-semibold text-blue">{p.finished}</summary>
            <ul className="mt-2 divide-y divide-border rounded-xl border border-border">
              {data.recent.map((o) => (
                <OpportunityCard key={o.id} o={o} userId={userId} canManage={canManage} staff={data.staff} showCustomer={false} showStage />
              ))}
            </ul>
          </details>
        ) : null}
      </div>
    </section>
  )
}
