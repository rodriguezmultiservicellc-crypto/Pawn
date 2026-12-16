/**
 * Which item of a Sol subscription is the PLAN.
 *
 * A shop's Sol subscription (platform Stripe account) carries the plan item
 * and, with the Websites add-on, extra items (`website`, `style:<slug>`). Stripe
 * keeps them in no promised order, so nothing may read `items.data[0]` as "the
 * plan": a plan change would swap the wrong item and the webhook would read
 * the wrong product / interval.
 *
 * An item is the plan item when:
 *   1. its Price says so: `price.metadata.sol_kind === 'plan'` (stamped by
 *      `syncStripePlans` on every plan price it creates or reuses), OR
 *   2. its Price carries NO `sol_kind` and its product is one of Sol's plan
 *      products (`subscription_plans.stripe_product_id`) — older plan prices
 *      made before the marker. The product id never changes when a plan's
 *      amount does (a new Price on the same Product), so this also finds a
 *      subscriber still on a deactivated old price.
 * A Price whose `sol_kind` is anything else (an add-on) is NEVER the plan,
 * whatever its product.
 *
 * Exactly one plan item, or an error — never a guess.
 */

export type PlanItemCandidate = {
  id: string
  price: {
    id: string
    /** A product id, or the expanded Product object. */
    product: string | { id: string } | null
    metadata?: Record<string, string> | null
    recurring?: { interval: 'day' | 'week' | 'month' | 'year' } | null
  }
}

export const SOL_KIND_PLAN = 'plan'

export class PlanItemError extends Error {
  constructor(
    readonly code: 'no_plan_item' | 'several_plan_items',
    readonly itemIds: string[] = [],
  ) {
    super(code)
    this.name = 'PlanItemError'
  }
}

export function productIdOf(item: PlanItemCandidate): string | null {
  const p = item.price?.product
  if (!p) return null
  return typeof p === 'string' ? p : p.id ?? null
}

function isPlanItem(item: PlanItemCandidate, planProductIds: ReadonlySet<string>): boolean {
  const kind = item.price?.metadata?.sol_kind
  if (kind) return kind === SOL_KIND_PLAN
  const product = productIdOf(item)
  return product !== null && planProductIds.has(product)
}

/**
 * The plan item of a subscription. `planProductIds` = Sol's plan products
 * (`subscription_plans.stripe_product_id`), for prices made before the marker.
 * Throws `PlanItemError` when there is no plan item or more than one.
 */
export function planItemOf<T extends PlanItemCandidate>(
  subscription: { items?: { data?: T[] | null } | null },
  planProductIds: Iterable<string | null | undefined>,
): T {
  const known = new Set<string>()
  for (const id of planProductIds) if (id) known.add(id)
  const items = subscription.items?.data ?? []
  const plans = items.filter((i) => isPlanItem(i, known))
  if (plans.length === 0) throw new PlanItemError('no_plan_item')
  if (plans.length > 1) throw new PlanItemError('several_plan_items', plans.map((i) => i.id))
  return plans[0]
}
