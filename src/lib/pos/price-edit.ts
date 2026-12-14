/**
 * The Unit box of an inventory piece on New sale (Eddy, 2026-12-14: "they
 * want to edit right there in the same control to 160 … and it actually does
 * the discount automatically").
 *
 * The piece keeps its list price as the line's unit price; a LOWER price the
 * clerk types becomes the line's discount, so the receipt, the sale page and
 * the reports show what was taken off. A HIGHER price is simply the unit
 * price (nothing to discount). Whole cents, like the rest of the cart.
 *
 * An inventory piece is always quantity 1, so the line's discount is the
 * difference itself. Pure — the browser imports it.
 */

import { r2, toMoney } from './cart'

export type PricedLine = { unit_price: string; line_discount: string }

/** Cents of a typed amount; null when it is empty, not a number or negative. */
function typedCents(text: string): number | null {
  const s = text.trim()
  if (s === '') return null
  const n = Number(s)
  if (!Number.isFinite(n) || n < 0) return null
  return Math.round(r2(n) * 100)
}

/**
 * What the line charges after the clerk typed `typed` in the Unit box of a
 * piece whose list price is `listPrice`. An empty or unreadable box puts the
 * list price back (no discount); a typed 0 gives the piece away.
 */
export function priceEdit(listPrice: string, typed: string): PricedLine {
  const list = Math.max(0, Math.round(r2(toMoney(listPrice)) * 100))
  const want = typedCents(typed)
  if (want == null) return { unit_price: (list / 100).toFixed(2), line_discount: '0' }
  if (want >= list) return { unit_price: (want / 100).toFixed(2), line_discount: '0' }
  return { unit_price: (list / 100).toFixed(2), line_discount: ((list - want) / 100).toFixed(2) }
}

/** The price the box shows for a line of quantity 1: unit price less its discount. */
export function chargedPrice(line: PricedLine): number {
  const unit = r2(toMoney(line.unit_price))
  const disc = r2(toMoney(line.line_discount))
  return Math.max(0, r2(unit - disc))
}
