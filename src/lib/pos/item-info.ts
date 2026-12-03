/**
 * The New sale line's item popup (the magnifier). Pure types, so the
 * browser may import it. Cost shows only with 'pos.see_cost' (patches/0191).
 */

export type CartItemInfo = {
  sku: string
  description: string
  /** What the shop paid (acquired cost, else cost basis); null = not shown (no 'pos.see_cost'). */
  cost: number | null
  listPrice: number | null
  /** When it was put in the system. */
  addedAt: string
  /** inventory_items.source: bought, pawn_forfeit, new_stock, … */
  source: string
  /** The vendor's name as kept on the piece (receiving writes it, rule 38). */
  vendor: string | null
  status: string
  /** Earlier sales of this same piece, newest first. */
  sales: Array<{ saleId: string; saleNumber: string; status: string; at: string; price: number; returned: boolean }>
  /** Units of the same product (same description + category) available now, this one included. */
  inStock: number
}
