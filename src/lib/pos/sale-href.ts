/**
 * Where a sale opens. A sale with a layaway plan opens the LAYAWAY page —
 * payments, schedule, cancel — not the bare sale (Eddy, 2026-12-01: "this is
 * an active layaway"). Every list that links a sale (header search, Sale
 * history, POS, customer page, dashboard) goes through this.
 */

/** The sale's layaway id from an embedded `layaways(id)` (one row or a list). */
export function layawayIdOf(embed: { id: string } | Array<{ id: string }> | null | undefined): string | null {
  if (!embed) return null
  if (Array.isArray(embed)) return embed[0]?.id ?? null
  return embed.id ?? null
}

export function saleHref(sale: { id: string; layaway_id?: string | null }): string {
  return sale.layaway_id ? `/pos/layaways/${sale.layaway_id}` : `/pos/sales/${sale.id}`
}
