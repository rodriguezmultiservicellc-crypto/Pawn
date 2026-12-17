import 'server-only'

/**
 * Plan locations — the one guarded write (rule 76). Pure rules in
 * plan-locations.ts, reads in plan-locations-read.ts. Service role: call only
 * after the caller's own check (Sol's superadmin on Admin > Tenants — only Sol
 * adds or re-enables a store, rule 51).
 *
 * `changeLocationsWithBilling` is the ONLY way a location is added or taken
 * away: a new branch (New tenant) and a store enabled / disabled. It refuses a
 * location above the plan when extra locations are not sold, and otherwise
 * goes through `changeSitesWithBilling` (Stripe first when it bills more), so
 * the extra-location item has the same one writer as websites, channels and
 * users.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { changeSitesWithBilling, type BillingRefusal } from './addons-server'
import { extraLocationsFor, locationDecision } from './plan-locations'
import { countLocations, extraLocationPrice, includedLocations } from './plan-locations-read'
import { billingStoreOf } from './plan-users-read'

export type LocationChangeRefusal = BillingRefusal | 'plan_location_limit'

export type PlanLocationsView = {
  locations: number
  /** null = no limit. */
  included: number | null
  comp: boolean
  /** Monthly cents of one extra location; null = not sold. */
  extraLocationCents: number | null
  extra: number
}

/** What Billing and Admin show (display only; the write decides again). */
export async function loadPlanLocationsView(tenantId: string): Promise<PlanLocationsView> {
  const admin = createAdminClient()
  const store = await billingStoreOf(tenantId, admin)
  const [locations, inc, price] = await Promise.all([
    countLocations(store, admin),
    includedLocations(store, admin),
    extraLocationPrice(admin),
  ])
  return {
    locations,
    included: inc.included,
    comp: inc.comp,
    extraLocationCents: price,
    extra: inc.comp ? 0 : extraLocationsFor(locations, inc.included),
  }
}

/**
 * Write a store change that adds (`delta` 1) or takes away (-1) one location
 * of `billingStoreId` (the chain HQ for a branch, else the store). Counted
 * from the database, then the decision. A rise above the plan is refused
 * (`plan_location_limit`) when extra locations are not sold — unless
 * `override` (New tenant's "ignore the plan gate") — and billed Stripe first
 * when they are; a fall is written first and Stripe follows (never refused,
 * even when billing cannot be read).
 */
export async function changeLocationsWithBilling<R extends { ok: boolean }>(args: {
  billingStoreId: string
  delta: 1 | -1
  override?: boolean
  actorId: string
  reason: string
  write: () => Promise<R>
}): Promise<R | { ok: false; error: LocationChangeRefusal; included?: number }> {
  const admin = createAdminClient()
  const removes = args.delta < 0
  let locations: number
  let inc: { included: number | null; comp: boolean }
  let price: number | null
  try {
    ;[locations, inc, price] = await Promise.all([
      countLocations(args.billingStoreId, admin),
      includedLocations(args.billingStoreId, admin),
      extraLocationPrice(admin),
    ])
  } catch (e) {
    console.error('[plan-locations] read', args.billingStoreId, args.reason, e instanceof Error ? e.message : e)
    if (removes) return args.write()
    return { ok: false, error: 'billing_unavailable' }
  }
  const next = Math.max(0, locations + args.delta)
  const decision = locationDecision({
    locations,
    next,
    included: inc.included,
    comp: inc.comp,
    extraLocationCents: price,
    override: args.override,
  })
  if (!decision.ok) return decision
  const extraBefore = inc.comp ? 0 : extraLocationsFor(locations, inc.included)
  const extraAfter = inc.comp || !decision.billed && !removes ? extraBefore : extraLocationsFor(next, inc.included)
  // Nothing about the extra-location item changes: just write.
  if (extraBefore === extraAfter) return args.write()
  return changeSitesWithBilling({
    tenantId: args.billingStoreId,
    actorId: args.actorId,
    reason: args.reason,
    next: (sites) => [...sites],
    nextExtraLocations: () => extraAfter,
    write: args.write,
    onlyRemoves: extraAfter < extraBefore,
  })
}
