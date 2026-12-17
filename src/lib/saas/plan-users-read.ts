import 'server-only'

/**
 * Plan users — the READS (rule 76): the billing store, the users it counts,
 * what its plan includes, the extra-user price. Shared by the add-on writer
 * (addons-server.ts, for the `extra_user` item) and the guarded membership
 * write (plan-users-server.ts). Service role, after the caller's check. A
 * failed read throws (rule 53).
 *
 * The BILLING STORE of a store is its chain HQ when it has one (a chain's
 * users are counted together and billed on the HQ's subscription — the Chain
 * plan's 20 users are for all its stores), else the store itself.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { allRows, chunks } from '@/lib/reports/all-rows'
import { amountToCents } from './addon-money'
import { ADDON_EXTRA_USER, type AddonPriceRow } from './addons'
import { extraUsersFor, maxUsersOf, planUserIds, type MembershipRow } from './plan-users'

type Admin = ReturnType<typeof createAdminClient>

/** The store whose subscription pays for this store's users: its chain HQ, else itself. */
export async function billingStoreOf(tenantId: string, admin: Admin = createAdminClient()): Promise<string> {
  const { data, error } = await admin.from('tenants').select('parent_tenant_id').eq('id', tenantId).maybeSingle()
  if (error) throw new Error(`billing store: ${error.message}`)
  if (!data) throw new Error('billing store: tenant not found')
  return data.parent_tenant_id ?? tenantId
}

/** The billing store and its active branches. */
async function storesBilledBy(billingStoreId: string, admin: Admin): Promise<string[]> {
  const { data, error } = await admin
    .from('tenants')
    .select('id')
    .eq('parent_tenant_id', billingStoreId)
    .eq('is_active', true)
    .is('deleted_at', null)
  if (error) throw new Error(`branches: ${error.message}`)
  return [billingStoreId, ...(data ?? []).map((r) => r.id)]
}

/** Sol's own operators (never plan users). */
async function superadminIds(admin: Admin): Promise<Set<string>> {
  const { data, error } = await admin.from('profiles').select('id').eq('role', 'superadmin')
  if (error) throw new Error(`superadmins: ${error.message}`)
  return new Set((data ?? []).map((r) => r.id))
}

/** Every membership of the billing store and its branches, and Sol's superadmins. A failed read throws (rule 53). */
export async function loadPlanMemberships(
  billingStoreId: string,
  admin: Admin = createAdminClient(),
): Promise<{ rows: MembershipRow[]; superadmins: Set<string> }> {
  const [stores, superadmins] = await Promise.all([storesBilledBy(billingStoreId, admin), superadminIds(admin)])
  const rows: MembershipRow[] = []
  for (const ids of chunks(stores)) {
    rows.push(
      ...(await allRows<MembershipRow>('plan_users', (from, to) =>
        admin
          .from('user_tenants')
          .select('tenant_id, user_id, role, is_active, quick_intake_only')
          .in('tenant_id', ids)
          .order('id')
          .range(from, to),
      )),
    )
  }
  return { rows, superadmins }
}

/** How many plan users the billing store has (its chain together). */
export async function countPlanUsers(billingStoreId: string, admin: Admin = createAdminClient()): Promise<number> {
  const { rows, superadmins } = await loadPlanMemberships(billingStoreId, admin)
  return planUserIds(rows, superadmins).size
}

/**
 * The users the billing store's plan includes: null = no limit (no
 * `max_users`, or complimentary). No subscription = the lowest active plan,
 * the same fallback as every plan gate (gates.ts).
 */
export async function includedUsers(
  billingStoreId: string,
  admin: Admin = createAdminClient(),
): Promise<{ included: number | null; comp: boolean }> {
  const { limits, comp } = await billingPlanLimits(billingStoreId, admin)
  return comp ? { included: null, comp: true } : { included: maxUsersOf(limits), comp: false }
}

/**
 * The billing store's plan `feature_limits` (users AND locations read them)
 * and whether it is complimentary. No subscription = the lowest active plan,
 * the same fallback as every plan gate (gates.ts). A failed read throws.
 */
export async function billingPlanLimits(
  billingStoreId: string,
  admin: Admin = createAdminClient(),
): Promise<{ limits: unknown; comp: boolean }> {
  const [tenant, sub] = await Promise.all([
    admin.from('tenants').select('website_billing_comp').eq('id', billingStoreId).maybeSingle(),
    admin
      .from('tenant_subscriptions')
      .select('plan:subscription_plans(feature_limits)')
      .eq('tenant_id', billingStoreId)
      .maybeSingle(),
  ])
  const failed = tenant.error ?? sub.error
  if (failed) throw new Error(`plan limits: ${failed.message}`)
  if (!tenant.data) throw new Error('plan limits: tenant not found')
  if (tenant.data.website_billing_comp) return { limits: null, comp: true }
  let limits = (sub.data?.plan as { feature_limits?: unknown } | null | undefined)?.feature_limits
  if (!sub.data) {
    const { data, error } = await admin
      .from('subscription_plans')
      .select('feature_limits')
      .eq('is_active', true)
      .order('sort_order', { ascending: true })
      .limit(1)
      .maybeSingle()
    if (error) throw new Error(`plan limits: ${error.message}`)
    limits = data?.feature_limits
  }
  return { limits, comp: false }
}

/** Users above the plan, for the add-on item (0 for a comp store or a plan with no limit). */
export async function loadExtraUsers(billingStoreId: string, admin: Admin = createAdminClient()): Promise<number> {
  const { included, comp } = await includedUsers(billingStoreId, admin)
  if (comp || included == null) return 0
  return extraUsersFor(await countPlanUsers(billingStoreId, admin), included)
}

export async function extraUserPrice(admin: Admin): Promise<number | null> {
  return addonMonthlyCents(ADDON_EXTRA_USER, admin)
}

/** An add-on's monthly price in cents; null = not sold (no row, blank or 0). A failed read throws. */
export async function addonMonthlyCents(code: string, admin: Admin): Promise<number | null> {
  const { data, error } = await admin
    .from('billing_addon_prices')
    .select('code, amount_monthly, stripe_price_monthly_id, stripe_price_yearly_id')
    .eq('code', code)
    .maybeSingle<AddonPriceRow>()
  if (error) throw new Error(`${code} price: ${error.message}`)
  const cents = data ? amountToCents(data.amount_monthly) : null
  return cents && cents > 0 ? cents : null
}

