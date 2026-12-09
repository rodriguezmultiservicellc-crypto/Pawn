/**
 * The customer price of a supplier item = the supplier's cost plus the
 * store's markup (supplier_connections.markup_pct, percent over cost), in
 * whole cents. Never stored: it follows the cost as the supplier's prices
 * move with the metals market (Quality Gold brief, section 5). Pure.
 */
export function customerPrice(cost: number | null, markupPct: number): number | null {
  if (cost == null || !Number.isFinite(cost) || cost < 0) return null
  const pct = Number.isFinite(markupPct) && markupPct > 0 ? markupPct : 0
  // Whole cents, half up, from cents × (100 + pct) / 100.
  const cents = Math.round(Math.round(cost * 10000) * (100 + pct) / 100 / 100)
  return cents / 100
}
