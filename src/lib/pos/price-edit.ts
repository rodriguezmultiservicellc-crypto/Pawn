/**
 * The Unit box of a cart line that came with a price — an inventory piece or
 * a quick sale button — on New sale (Eddy, 2026-12-14: "they want to edit
 * right there in the same control to 160 … and it actually does the discount
 * automatically"; then: a quick sale button's price too).
 *
 * The line keeps its ORIGINAL price as the unit price; a LOWER price the
 * clerk types becomes the line's discount, so the receipt, the sale page and
 * the reports show what was taken off. A HIGHER price is simply the unit
 * price (nothing to discount). A line that came with no price (a button at
 * $0.00) just takes what is typed. Whole cents, like the rest of the cart.
 *
 * The typed price is the price of EACH unit; the line's discount is for the
 * whole line (each × quantity), which is why the quantity is a REQUIRED
 * argument and a quantity change goes through `withQuantity`.
 *
 * Pure — the browser imports it.
 */

import { computeLineTotal, r2, toMoney } from './cart'

export type PricedLine = { unit_price: string; line_discount: string }

const cents = (v: string | number): number => Math.round(r2(toMoney(v)) * 100)
const money = (c: number): string => (c / 100).toFixed(2)

/** A usable quantity: anything not a positive number counts as 1. */
function qtyOf(quantity: string | number): number {
  const n = Number(quantity)
  return Number.isFinite(n) && n > 0 ? n : 1
}

/** Cents of a typed amount; null when it is empty, not a number or negative. */
function typedCents(text: string): number | null {
  const s = text.trim()
  if (s === '') return null
  const n = Number(s)
  if (!Number.isFinite(n) || n < 0) return null
  return cents(n)
}

/**
 * What the line charges after the clerk typed `typed` (the price of each
 * unit) in the Unit box of a line whose original price is `listPrice`. An
 * empty or unreadable box puts the original price back (no discount); a
 * typed 0 gives it away.
 */
export function priceEdit(listPrice: string, typed: string, quantity: string | number): PricedLine {
  const list = Math.max(0, cents(listPrice))
  const want = typedCents(typed)
  if (want == null) return { unit_price: money(list), line_discount: '0' }
  if (want >= list) return { unit_price: money(want), line_discount: '0' }
  return { unit_price: money(list), line_discount: money(Math.round((list - want) * qtyOf(quantity))) }
}

/** The price of each unit the box shows: unit price less its share of the line's discount. */
export function chargedPrice(line: PricedLine & { quantity: string | number }): number {
  const unit = cents(line.unit_price)
  const each = Math.round(cents(line.line_discount) / qtyOf(line.quantity))
  return Math.max(0, unit - each) / 100
}

/**
 * What the lines' own discounts took off, in dollars — the "Item discounts"
 * row of the cart's totals. Each line counts what really came off (its full
 * price less its total: a line never goes below 0), so
 * subtotal before item discounts = the cart's subtotal + this.
 */
export function itemDiscountTotal(
  lines: ReadonlyArray<PricedLine & { quantity: string | number }>,
): number {
  let off = 0
  for (const l of lines) {
    const full = Math.round(cents(l.unit_price) * toMoney(l.quantity))
    off += Math.max(0, full - Math.round(computeLineTotal(l) * 100))
  }
  return off / 100
}

/**
 * The same line at another quantity: the price of each unit stays, so the
 * line's discount grows or shrinks with the quantity.
 */
export function withQuantity<T extends PricedLine & { quantity: string }>(line: T, quantity: string): T {
  const each = cents(line.unit_price) - Math.round(chargedPrice(line) * 100)
  return {
    ...line,
    quantity,
    line_discount: each > 0 ? money(Math.round(each * qtyOf(quantity))) : '0',
  }
}
