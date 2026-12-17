'use client'

import Link from 'next/link'
import { UsersThree } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { formatAddonCents } from '@/lib/saas/addon-money'
import type { PlanUsersView } from '@/lib/saas/plan-users-server'

/**
 * The text of a plan-user refusal (`planUserErrorCode`), or null when the code
 * is not one: `plan_user_limit:<n>`, billing_required, addon_not_ready,
 * billing_unavailable (rule 76).
 */
export function usePlanUserError(): (code: string) => string | null {
  const { t } = useI18n()
  const e = t.planUsers.errors
  return (code: string) => {
    const limit = /^plan_user_limit:(\d+)$/.exec(code)
    if (limit) return e.plan_user_limit.replace('{n}', limit[1])
    if (code === 'billing_required' || code === 'addon_not_ready' || code === 'billing_unavailable') return e[code]
    return null
  }
}

/**
 * "Users on your plan" (Team, Billing): how many plan users the store has
 * (its chain together), what the plan includes and what an extra one costs.
 * Display only — the Team actions decide again (plan-users-server.ts).
 * `view` null = the read failed: said so, never a 0.
 */
export function PlanUsersCard({ view, billingLink = true }: { view: PlanUsersView | null; billingLink?: boolean }) {
  const { t } = useI18n()
  const p = t.planUsers
  if (!view) {
    return <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted">{p.readFailed}</p>
  }
  const users = String(view.users)
  const headline = view.comp
    ? p.comp.replace('{users}', users)
    : view.included == null
      ? p.noLimit.replace('{users}', users)
      : p.count.replace('{users}', users).replace('{included}', String(view.included))
  const price = view.extraUserCents ? formatAddonCents(view.extraUserCents) : null
  const limited = !view.comp && view.included != null
  return (
    <section className="rounded-xl border border-border bg-card p-4" aria-labelledby="plan-users-h">
      <div className="flex items-center gap-2">
        <UsersThree size={18} className="text-foreground" />
        <h2 id="plan-users-h" className="text-sm font-semibold text-foreground">{p.title}</h2>
      </div>
      <p className="mt-1 text-sm text-foreground">{headline}</p>
      {limited && view.extra > 0 && price ? (
        <p className="mt-1 text-sm text-foreground">{p.extraNow.replace('{extra}', String(view.extra)).replace('{price}', price)}</p>
      ) : null}
      {limited ? (
        <p className="mt-1 text-xs text-muted">
          {price ? p.extraPrice.replace('{price}', price) : p.notSold}
          {!price && billingLink ? (
            <>
              {' '}
              <Link href="/billing" className="text-blue hover:underline">
                {t.nav.billing}
              </Link>
            </>
          ) : null}
        </p>
      ) : null}
      {view.chain ? <p className="mt-1 text-xs text-muted">{p.chain}</p> : null}
      <p className="mt-1 text-xs text-muted">{p.notCounted}</p>
    </section>
  )
}
