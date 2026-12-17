/**
 * Locations on a store's Sol plan, and what happens when one more is added
 * (rule 76; Eddy, 2026-12-17: "build the extra location for 69"). Pure — the
 * reads and the guarded write are plan-locations-server.ts.
 *
 * - A location is an ACTIVE, not deleted store that is not a chain's head
 *   office (a `chain_hq` row has no shop floor). A standalone store is one
 *   location; a chain's locations are its active branches.
 * - They are counted on the BILLING store: the chain HQ for a branch, else the
 *   store itself — the same store that pays for the chain's users.
 * - The plan includes `feature_limits.max_locations` (Chain 3, the others 1;
 *   NULL = no limit). A complimentary store has no limit and pays for none.
 * - Above that, each location is the add-on `extra_location` at the price on
 *   Admin > Add-ons billing (the one writer, `syncShopAddons`). While that
 *   price is not set (blank or 0) the plan's number is a HARD limit: a new or
 *   re-enabled location is refused. Nothing is ever switched off for being
 *   over it (a plan change downward leaves every store open).
 */

export type StoreRow = {
  id: string
  parent_tenant_id: string | null
  tenant_type: string
  is_active: boolean
  deleted_at?: string | null
}

/** Does this store count as a location? */
export function isLocation(row: StoreRow): boolean {
  return row.is_active === true && !row.deleted_at && row.tenant_type !== 'chain_hq'
}

/** The store that pays for this one's locations: its chain HQ, else itself. */
export function billingStoreOfRow(row: Pick<StoreRow, 'id' | 'parent_tenant_id'>): string {
  return row.parent_tenant_id ?? row.id
}

/** A plan's `feature_limits.max_locations`: a number, or null = no limit. */
export function maxLocationsOf(featureLimits: unknown): number | null {
  const v = (featureLimits as Record<string, unknown> | null | undefined)?.max_locations
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

/** Locations above what the plan includes (0 when it has no limit). */
export function extraLocationsFor(locations: number, included: number | null): number {
  if (included == null) return 0
  return Math.max(0, Math.trunc(locations) - Math.max(0, Math.trunc(included)))
}

export type LocationDecision =
  /** Within the plan, no limit, complimentary, or fewer: just write it. */
  | { ok: true; billed: false }
  /** Above the plan: it goes on the bill as an extra location (Stripe first). */
  | { ok: true; billed: true }
  /** Above the plan and extra locations are not sold (no price): refused. */
  | { ok: false; error: 'plan_location_limit'; included: number }

/**
 * May the billing store go from `locations` to `next`? Lowering is always
 * allowed. `override` = Sol's superadmin chose "ignore the plan gate" on New
 * tenant: the hard limit is not applied, but a priced extra location is still
 * billed.
 */
export function locationDecision(args: {
  locations: number
  next: number
  included: number | null
  comp: boolean
  /** The extra-location price in cents a month; null / 0 = not sold. */
  extraLocationCents: number | null
  override?: boolean
}): LocationDecision {
  if (args.comp || args.included == null) return { ok: true, billed: false }
  if (args.next <= args.locations) return { ok: true, billed: false }
  if (args.next <= args.included) return { ok: true, billed: false }
  if (!args.extraLocationCents || args.extraLocationCents <= 0) {
    if (args.override) return { ok: true, billed: false }
    return { ok: false, error: 'plan_location_limit', included: args.included }
  }
  return { ok: true, billed: true }
}

/** The one error string an action returns: `plan_location_limit:<n>` or the refusal as is. */
export function planLocationErrorCode(r: { error: string; included?: number }): string {
  return r.error === 'plan_location_limit' && typeof r.included === 'number' ? `plan_location_limit:${r.included}` : r.error
}

/**
 * Every billing store's locations and extra locations at once (Admin >
 * Add-ons billing). `included` = the plan's locations per billing store (null
 * = no limit); a comp store is billed for none.
 */
export function locationsByStore(args: {
  stores: readonly StoreRow[]
  included: (billingStoreId: string) => number | null
  comp: ReadonlySet<string>
}): Map<string, { locations: number; extra: number }> {
  const count = new Map<string, number>()
  for (const s of args.stores) {
    if (!isLocation(s)) continue
    const store = billingStoreOfRow(s)
    count.set(store, (count.get(store) ?? 0) + 1)
  }
  const out = new Map<string, { locations: number; extra: number }>()
  for (const [store, locations] of count) {
    out.set(store, { locations, extra: args.comp.has(store) ? 0 : extraLocationsFor(locations, args.included(store)) })
  }
  return out
}
