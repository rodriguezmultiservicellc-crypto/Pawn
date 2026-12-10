/**
 * "Qty available" on the inventory list (Eddy, 2026-12-10). Every piece is
 * its own inventory row (rule 38), so the quantity of an item is how many
 * AVAILABLE pieces are the same item:
 *   - same brand + model (the supplier's style number) when the piece has a model;
 *   - else the same description.
 * Case and outer spaces do not count. Pure; the page does the reading.
 */

export type SameItemFields = {
  brand: string | null
  model: string | null
  description: string
}

const norm = (s: string | null | undefined) => (s ?? '').trim().toLowerCase()

export function sameItemKey(it: SameItemFields): string {
  const model = norm(it.model)
  if (model) return `m:${norm(it.brand)}|${model}`
  return `d:${norm(it.description)}`
}

/** Available pieces per sameItemKey. */
export function countAvailableByKey(rows: ReadonlyArray<SameItemFields>): Map<string, number> {
  const out = new Map<string, number>()
  for (const r of rows) {
    const k = sameItemKey(r)
    out.set(k, (out.get(k) ?? 0) + 1)
  }
  return out
}
