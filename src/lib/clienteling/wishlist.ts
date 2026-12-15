/**
 * The Sales CRM's wish list (patches/0248; CLAUDE.md rule 68). Pure — the
 * browser may import it, and phase 6's automatic follow-ups call `wishMatch`.
 *
 * WISH_KINDS is also a CHECK in 0248: change both. What a wish is matched
 * with (item_key, price_when_added, stock_when_added) is written by the
 * DATABASE when the wish is saved — never by app code.
 */

import { cents } from './opportunities'

export const WISH_KINDS = ['inventory', 'catalog', 'note'] as const
export type WishKind = (typeof WISH_KINDS)[number]

/** The column CHECKs of 0248. */
export const WISH_DESCRIPTION_MAX = 300
export const WISH_OCCASION_MAX = 60
/** How many removed / got wishes the customer's card shows. */
export const WISH_CLOSED_MAX = 10
/** How many results a search on the wish card shows. */
export const WISH_SEARCH_MAX = 20

export type WishState = 'open' | 'removed' | 'fulfilled'

export function wishState(w: { removed_at: string | null; fulfilled_at: string | null }): WishState {
  if (w.fulfilled_at) return 'fulfilled'
  if (w.removed_at) return 'removed'
  return 'open'
}

// ── What a person types ─────────────────────────────────────────────────────

export type WishError = 'bad_wish_kind' | 'wish_description_required' | 'wish_description_too_long' | 'wish_occasion_too_long'

/**
 * A wish as typed. `description` is kept only for a typed wish ('note'): a
 * piece from stock or a catalog item gets its words from the database.
 */
export function cleanWish(input: {
  kind: string
  description: string
  occasion: string
}): { ok: true; value: { kind: WishKind; description: string | null; occasion: string | null } } | { ok: false; error: WishError } {
  const kind = WISH_KINDS.find((k) => k === input.kind)
  if (!kind) return { ok: false, error: 'bad_wish_kind' }
  const occasion = String(input.occasion ?? '').trim()
  if (occasion.length > WISH_OCCASION_MAX) return { ok: false, error: 'wish_occasion_too_long' }
  let description: string | null = null
  if (kind === 'note') {
    description = String(input.description ?? '').trim()
    if (description === '') return { ok: false, error: 'wish_description_required' }
    if (description.length > WISH_DESCRIPTION_MAX) return { ok: false, error: 'wish_description_too_long' }
  }
  return { ok: true, value: { kind, description, occasion: occasion === '' ? null : occasion } }
}

// ── What is in stock for a wish ─────────────────────────────────────────────

/** A piece of stock, as `wishMatch` needs it (inventory_items columns). */
export type StockPiece = {
  id: string
  same_item_key: string | null
  status: string
  list_price: number | null
  reserved_order_id: string | null
  deleted_at: string | null
}

/** Can be sold today: in stock, not held for an online order or a live sale, not deleted. */
export function isSellableNow(p: Pick<StockPiece, 'status' | 'reserved_order_id' | 'deleted_at'>): boolean {
  return p.status === 'available' && p.reserved_order_id === null && p.deleted_at === null
}

export type WishMatch<P> = {
  /** Pieces of the wished item that can be sold today, cheapest first (no price last). */
  available: P[]
  /** Of those, the ones that were not on the shelf the day of the wish. */
  cameIn: P[]
  /** Of those, the ones priced below the price the day of the wish. */
  cheaper: P[]
  /** The lowest price in stock, in cents, or null. */
  lowestCents: number | null
}

/**
 * What the store has for a wish now. Only an OPEN wish with an item key
 * matches anything (a typed wish never does). Phase 6 turns `cameIn` and
 * `cheaper` into follow-ups; the wish card shows all of it.
 */
export function wishMatch<P extends StockPiece>(
  w: {
    item_key: string | null
    price_when_added: number | null
    stock_when_added: ReadonlyArray<string>
    removed_at: string | null
    fulfilled_at: string | null
  },
  pieces: ReadonlyArray<P>,
): WishMatch<P> {
  if (w.item_key === null || wishState(w) !== 'open') return { available: [], cameIn: [], cheaper: [], lowestCents: null }
  const available = pieces
    .filter((p) => p.same_item_key === w.item_key && isSellableNow(p))
    .sort((a, b) => {
      if (a.list_price !== b.list_price) {
        if (a.list_price === null) return 1
        if (b.list_price === null) return -1
        const diff = cents(a.list_price) - cents(b.list_price)
        if (diff !== 0) return diff
      }
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
    })
  const then = new Set(w.stock_when_added)
  const cameIn = available.filter((p) => !then.has(p.id))
  const limit = w.price_when_added === null ? null : cents(w.price_when_added)
  const cheaper = limit === null ? [] : available.filter((p) => p.list_price !== null && cents(p.list_price) < limit)
  const priced = available.filter((p) => p.list_price !== null)
  return { available, cameIn, cheaper, lowestCents: priced.length === 0 ? null : cents(priced[0].list_price) }
}

/** The price now against the price then, in whole cents; null when either is unknown. */
export function priceChange(then: number | null, now: number | null): 'lower' | 'higher' | 'same' | null {
  if (then === null || now === null) return null
  const a = cents(then)
  const b = cents(now)
  return b < a ? 'lower' : b > a ? 'higher' : 'same'
}

// ── What the wish card's searches answer (never a cost) ──────────────────────

export type WishInventoryHit = { id: string; sku: string; description: string; price: number | null; status: string }
export type WishCatalogHit = { id: string; style: string; description: string | null; price: number | null; discontinued: boolean }
