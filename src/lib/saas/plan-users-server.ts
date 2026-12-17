import 'server-only'

/**
 * Plan users — the reads and the one guarded write (rule 76). Pure rules in
 * plan-users.ts. Service role: call only after the caller's own check
 * (owner / chain_admin on Team).
 *
 * - Reads (billing store, count, included, price) are plan-users-read.ts.
 * - `changeUsersWithBilling` is the ONLY way a membership becomes, or stops
 *   being, a plan user: invite, reactivate / deactivate, quick-intake lock on /
 *   off. It refuses a user above the plan when extra users are not sold, and
 *   otherwise goes through `changeSitesWithBilling` (Stripe first when it bills
 *   more), so the extra-user item has the same one writer as websites and
 *   channels.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { changeSitesWithBilling, type BillingRefusal } from './addons-server'
import { extraUsersFor, planUsersAfter, seatDecision, type MembershipAfter } from './plan-users'
import { billingStoreOf, countPlanUsers, extraUserPrice, includedUsers, loadPlanMemberships } from './plan-users-read'

export type PlanUsersView = {
  users: number
  /** null = no limit. */
  included: number | null
  comp: boolean
  /** Monthly cents of one extra user; null = extra users not sold. */
  extraUserCents: number | null
  extra: number
  /** The store is part of a chain: its users are counted with the chain's. */
  chain: boolean
}

/** What Team and Billing show (display only; the write decides again). */
export async function loadPlanUsersView(tenantId: string): Promise<PlanUsersView> {
  const admin = createAdminClient()
  const store = await billingStoreOf(tenantId, admin)
  const [users, inc, price, hq] = await Promise.all([
    countPlanUsers(store, admin),
    includedUsers(store, admin),
    extraUserPrice(admin),
    admin.from('tenants').select('tenant_type').eq('id', store).maybeSingle(),
  ])
  if (hq.error) throw new Error(`plan users view: ${hq.error.message}`)
  return {
    users,
    included: inc.included,
    comp: inc.comp,
    extraUserCents: price,
    extra: inc.comp ? 0 : extraUsersFor(users, inc.included),
    chain: store !== tenantId || hq.data?.tenant_type === 'chain_hq',
  }
}

export type UserChangeRefusal = BillingRefusal | 'plan_user_limit'

/** One membership (this store, this person — null = an account not made yet) as it will be. */
export type MembershipChange = { tenantId: string; userId: string | null; after: MembershipAfter }

type Planned =
  | { ok: false; error: UserChangeRefusal; included?: number }
  | { ok: true; store: string; users: number; next: number; extraBefore: number; extraAfter: number }

/** Count the plan users before and after the change, and decide (no write). */
async function plan(change: MembershipChange, reason: string): Promise<Planned> {
  const admin = createAdminClient()
  try {
    const store = await billingStoreOf(change.tenantId, admin)
    const [{ rows, superadmins }, inc, price] = await Promise.all([
      loadPlanMemberships(store, admin),
      includedUsers(store, admin),
      extraUserPrice(admin),
    ])
    // A person with no account yet is in no row: an id no row has adds them.
    const counted = planUsersAfter(rows, superadmins, {
      tenantId: change.tenantId,
      userId: change.userId ?? 'new-account',
      after: change.after,
    })
    const seat = seatDecision({ users: counted.before, next: counted.after, included: inc.included, comp: inc.comp, extraUserCents: price })
    if (!seat.ok) return { ok: false, error: seat.error, included: seat.included }
    return {
      ok: true,
      store,
      users: counted.before,
      next: counted.after,
      extraBefore: inc.comp ? 0 : extraUsersFor(counted.before, inc.included),
      extraAfter: inc.comp ? 0 : extraUsersFor(counted.after, inc.included),
    }
  } catch (e) {
    console.error('[plan-users] read', change.tenantId, reason, e instanceof Error ? e.message : e)
    return { ok: false, error: 'billing_unavailable' }
  }
}

/**
 * Would this membership change be allowed? The quick check BEFORE an invite
 * creates an account (`userId` null = a new account). Display / early refusal
 * only — `changeUsersWithBilling` decides again at the write.
 */
export async function checkUserChange(change: MembershipChange): Promise<{ ok: true } | { ok: false; error: UserChangeRefusal; included?: number }> {
  const p = await plan(change, 'check')
  return p.ok ? { ok: true } : p
}

/**
 * Write a membership change with the plan's users in step. Counted again from
 * the database (the whole chain), never ±1. A rise above the plan is refused
 * (`plan_user_limit`) when extra users are not sold, else billed Stripe first;
 * a fall is written first and Stripe follows (never refused). Billing
 * unreadable: a change that may add a user is refused (`billing_unavailable`),
 * one that only takes one away (`after.is_active` false, or the quick-intake
 * lock put on) still goes ahead. `write` is the database write.
 */
export async function changeUsersWithBilling<R extends { ok: boolean }>(args: {
  change: MembershipChange & { userId: string }
  actorId: string
  reason: string
  write: () => Promise<R>
}): Promise<R | { ok: false; error: UserChangeRefusal; included?: number }> {
  const removes = !args.change.after.is_active || args.change.after.quick_intake_only === true
  const p = await plan(args.change, args.reason)
  if (!p.ok) {
    if (p.error === 'billing_unavailable' && removes) return args.write()
    return p
  }
  // Nothing about the extra-user item changes (comp, no limit, within the
  // plan on both sides, or the count did not move): just write.
  if (p.extraBefore === p.extraAfter) return args.write()
  return changeSitesWithBilling({
    tenantId: p.store,
    actorId: args.actorId,
    reason: args.reason,
    next: (sites) => [...sites],
    nextExtraUsers: () => p.extraAfter,
    write: args.write,
    onlyRemoves: p.extraAfter < p.extraBefore,
  })
}
