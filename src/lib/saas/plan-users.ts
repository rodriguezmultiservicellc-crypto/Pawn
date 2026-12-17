/**
 * Who counts as a user of a store's Sol plan, and what happens when one more
 * is added (rule 76; Eddy, 2026-12-17). Pure — the reads and the writes are
 * plan-users-server.ts.
 *
 * - A plan user is an ACTIVE STAFF membership. Never counted: a person locked
 *   to quick intake (the phone, `quick_intake_only`, rule 64), portal
 *   customers (role 'client'), inactive members and Sol's own superadmin.
 *   One person counts once, however many stores of the chain they work at.
 * - The plan includes `max_users` (feature_limits; NULL = no limit). A
 *   complimentary store has no limit and pays for nobody.
 * - Above the plan's number, each user is the add-on `extra_user` at the price
 *   saved on Admin > Websites billing (the same one writer as websites and
 *   channels, `syncShopAddons`). While that price is not set (blank or 0), the
 *   plan's number is a HARD limit: a new user is refused, nobody is ever
 *   removed or switched off for being over it (a plan change downward leaves
 *   everyone working; only adding is refused).
 */

export type MembershipRow = {
  tenant_id: string
  user_id: string
  role: string
  is_active: boolean
  quick_intake_only: boolean | null
}

/** Is this membership a plan user? `superadmins` = Sol's own operators (never counted). */
export function isPlanUser(row: MembershipRow, superadmins: ReadonlySet<string>): boolean {
  return (
    row.is_active === true &&
    row.role !== 'client' &&
    row.quick_intake_only !== true &&
    !superadmins.has(row.user_id)
  )
}

/** The people who count, each once (a chain's memberships across its stores). */
export function planUserIds(rows: readonly MembershipRow[], superadmins: ReadonlySet<string>): Set<string> {
  const out = new Set<string>()
  for (const r of rows) if (isPlanUser(r, superadmins)) out.add(r.user_id)
  return out
}

/** The membership fields a change sets (the row as it will be). */
export type MembershipAfter = Pick<MembershipRow, 'role' | 'is_active'> & { quick_intake_only?: boolean | null }

/**
 * The plan users after ONE membership (tenant, user) becomes `after` — its row
 * changed, or added when it does not exist yet. Counting the whole set again
 * (not ±1) keeps it right when the person already counts at a sister store,
 * is Sol's superadmin, or is invited again while active.
 */
export function planUsersAfter(
  rows: readonly MembershipRow[],
  superadmins: ReadonlySet<string>,
  change: { tenantId: string; userId: string; after: MembershipAfter },
): { before: number; after: number } {
  const before = planUserIds(rows, superadmins).size
  let found = false
  const next = rows.map((r) => {
    if (r.tenant_id !== change.tenantId || r.user_id !== change.userId) return r
    found = true
    return { ...r, ...change.after, quick_intake_only: change.after.quick_intake_only ?? r.quick_intake_only }
  })
  if (!found) {
    next.push({
      tenant_id: change.tenantId,
      user_id: change.userId,
      role: change.after.role,
      is_active: change.after.is_active,
      quick_intake_only: change.after.quick_intake_only ?? false,
    })
  }
  return { before, after: planUserIds(next, superadmins).size }
}

/** A plan's `feature_limits.max_users`: a number, or null = no limit. */
export function maxUsersOf(featureLimits: unknown): number | null {
  const v = (featureLimits as Record<string, unknown> | null | undefined)?.max_users
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

/** Users above what the plan includes (0 when it has no limit). */
export function extraUsersFor(users: number, included: number | null): number {
  if (included == null) return 0
  return Math.max(0, Math.trunc(users) - Math.max(0, Math.trunc(included)))
}

export type SeatDecision =
  /** Within the plan, no limit, or complimentary: just write it. */
  | { ok: true; billed: false }
  /** Above the plan: it goes on the bill as an extra user (Stripe first). */
  | { ok: true; billed: true }
  /** Above the plan and extra users are not sold (no price): refused. */
  | { ok: false; error: 'plan_user_limit'; included: number }

/**
 * May the store go from `users` to `next` plan users? Lowering is always
 * allowed. Whether a BILLED extra user may be added (subscription on Stripe,
 * not past due…) is decided after this by `decideChange` — this only says
 * whether it is billed at all.
 */
export function seatDecision(args: {
  users: number
  next: number
  included: number | null
  comp: boolean
  /** The extra-user price in cents a month; null / 0 = not sold. */
  extraUserCents: number | null
}): SeatDecision {
  if (args.comp || args.included == null) return { ok: true, billed: false }
  if (args.next <= args.users) return { ok: true, billed: false }
  if (args.next <= args.included) return { ok: true, billed: false }
  if (!args.extraUserCents || args.extraUserCents <= 0) {
    return { ok: false, error: 'plan_user_limit', included: args.included }
  }
  return { ok: true, billed: true }
}

/**
 * The one error string an action returns for a refusal: `plan_user_limit:<n>`
 * (n = the users the plan includes) or the refusal / write error as is. The
 * screen reads it back with `planUserErrorText` (usePlanUserError).
 */
export function planUserErrorCode(r: { error: string; included?: number }): string {
  return r.error === 'plan_user_limit' && typeof r.included === 'number' ? `plan_user_limit:${r.included}` : r.error
}

/**
 * Every billing store's plan users and extra users at once (Admin > Websites
 * billing). `parentOf` maps each store to its chain HQ (null = none); a
 * branch's users count on its HQ. `included` = the plan's users per billing
 * store (null = no limit); a comp store is billed for nobody.
 */
export function planUsersByStore(args: {
  memberships: readonly MembershipRow[]
  superadmins: ReadonlySet<string>
  parentOf: ReadonlyMap<string, string | null>
  included: (billingStoreId: string) => number | null
  comp: ReadonlySet<string>
}): Map<string, { users: number; extra: number }> {
  const byStore = new Map<string, MembershipRow[]>()
  for (const m of args.memberships) {
    if (!args.parentOf.has(m.tenant_id)) continue
    const store = args.parentOf.get(m.tenant_id) ?? m.tenant_id
    byStore.set(store, [...(byStore.get(store) ?? []), m])
  }
  const out = new Map<string, { users: number; extra: number }>()
  for (const [store, rows] of byStore) {
    const users = planUserIds(rows, args.superadmins).size
    out.set(store, { users, extra: args.comp.has(store) ? 0 : extraUsersFor(users, args.included(store)) })
  }
  return out
}
