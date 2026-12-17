import 'server-only'

/**
 * Plan locations — the READS (rule 76; plan-locations.ts has the rules).
 * Shared by the add-on writer (addons-server.ts, for the `extra_location`
 * item) and the guarded store writes (plan-locations-server.ts). Service
 * role, after the caller's check. A failed read throws (rule 53).
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { ADDON_EXTRA_LOCATION } from './addons'
import { extraLocationsFor, isLocation, maxLocationsOf, type StoreRow } from './plan-locations'
import { addonMonthlyCents, billingPlanLimits } from './plan-users-read'

type Admin = ReturnType<typeof createAdminClient>

/** How many locations the billing store has: itself (when it is a shop floor) and its branches. */
export async function countLocations(billingStoreId: string, admin: Admin = createAdminClient()): Promise<number> {
  const { data, error } = await admin
    .from('tenants')
    .select('id, parent_tenant_id, tenant_type, is_active, deleted_at')
    .or(`id.eq.${billingStoreId},parent_tenant_id.eq.${billingStoreId}`)
    .returns<StoreRow[]>()
  if (error) throw new Error(`locations: ${error.message}`)
  return (data ?? []).filter(isLocation).length
}

/** The locations the billing store's plan includes: null = no limit (no `max_locations`, or complimentary). */
export async function includedLocations(
  billingStoreId: string,
  admin: Admin = createAdminClient(),
): Promise<{ included: number | null; comp: boolean }> {
  const { limits, comp } = await billingPlanLimits(billingStoreId, admin)
  return comp ? { included: null, comp: true } : { included: maxLocationsOf(limits), comp: false }
}

/** Locations above the plan, for the add-on item (0 for a comp store or a plan with no limit). */
export async function loadExtraLocations(billingStoreId: string, admin: Admin = createAdminClient()): Promise<number> {
  const { included, comp } = await includedLocations(billingStoreId, admin)
  if (comp || included == null) return 0
  return extraLocationsFor(await countLocations(billingStoreId, admin), included)
}

/** The extra-location price in cents a month; null = not sold. */
export async function extraLocationPrice(admin: Admin = createAdminClient()): Promise<number | null> {
  return addonMonthlyCents(ADDON_EXTRA_LOCATION, admin)
}
