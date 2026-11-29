/**
 * Receiving inventory from a vendor (patches/0140; Eddy, 2026-11-29). Pure.
 *
 * A receipt holds cost GROUPS; each group has one way of pricing:
 *   piece       every piece costs `rate`.
 *   gram        every piece costs its weight x `rate`, to the cent.
 *   group_gram  the group costs groupGrams x `rate`, to the cent, split over
 *               its pieces by weight — equal shares when the pieces were not
 *               all weighed. Every piece is its own inventory item (Eddy).
 * A piece row with a quantity of N becomes N items (same weight each).
 *
 * The split is in whole cents and adds up to the group cost exactly
 * (largest remainder). inventory_receipt_create() checks the same rules and
 * refuses a receipt that does not add up — change one side, change the
 * other. Products are done in integers (BigInt) so they round like the
 * database's ROUND(numeric, 2), never like a float.
 */

export type Vendor = {
  id: string
  name: string
  contact_name: string | null
  phone: string | null
  email: string | null
  notes: string | null
  is_active: boolean
}

export const RECEIPT_PRICINGS =['piece', 'gram', 'group_gram'] as const
export type ReceiptPricing = (typeof RECEIPT_PRICINGS)[number]

/** At most this many items on one receipt (a big lot is a few receipts). */
export const RECEIPT_MAX_ITEMS = 500

/** One piece row as typed (strings straight from the inputs). */
export type ReceiptPieceInput = {
  description: string
  category: string
  /** Grams for ONE piece; '' = not weighed. */
  weight: string
  /** Copies of this piece; '' = 1. */
  qty: string
  listPrice: string
}

export type ReceiptGroupInput = {
  pricing: ReceiptPricing
  rate: string
  /** group_gram only. */
  groupGrams: string
  metal: string
  karat: string
  pieces: ReceiptPieceInput[]
}

export type ReceiptItem = {
  /** The piece row (index in the group's pieces) this item came from. */
  piece: number
  description: string
  category: string
  weightGrams: number | null
  listPrice: number | null
  cost: number
}

export type ReceiptGroupError =
  | 'rate'
  | 'groupGrams'
  | 'noPieces'
  | 'description'
  | 'weight'
  | 'weightRequired'
  | 'qty'
  | 'listPrice'

export type CostedGroup =
  | { ok: true; items: ReceiptItem[]; cost: number; weighedGrams: number | null }
  | { ok: false; error: ReceiptGroupError; piece?: number }

const SCALE = BigInt(10000) // 4 decimals, as NUMERIC(…,4)

/**
 * A typed amount as a plain decimal: "$1,200.50" → "1200.50", "1.2g" /
 * "1.2 g" / "1.2 grams" → "1.2". '' when blank, null when it is not a
 * non-negative number. What is sent to the database is this, never the
 * raw text.
 */
export function cleanNumber(raw: string): string | null {
  const s = raw
    .trim()
    .replace(/^\$/, '')
    .replace(/\s*(g|gr|grs|gram|grams)\.?$/i, '')
    .replace(/[,\s]/g, '')
  if (s === '') return raw.trim() === '' ? '' : null
  return /^\d+(\.\d+)?$|^\.\d+$/.test(s) ? s : null
}

/** A non-negative decimal (as cleanNumber reads it) with at most 4 places
 *  as an integer x 10^4; null when blank or not such a number. */
export function toScaled(raw: string): bigint | null {
  const s = cleanNumber(raw)
  if (!s) return null
  // Round to 4 places like ROUND(x, 4).
  const [int, frac = ''] = s.split('.')
  const padded = (frac + '00000').slice(0, 5)
  let n = BigInt(int || '0') * SCALE + BigInt(padded.slice(0, 4))
  if (Number(padded[4]) >= 5) n += BigInt(1)
  return n
}

/** (a x 10^4) x (b x 10^4) → cents, rounded half up (ROUND(a*b, 2)). */
function productCents(a: bigint, b: bigint): bigint {
  // a*b is x 10^8; cents are x 10^2 → divide by 10^6.
  return (a * b + BigInt(500000)) / BigInt(1000000)
}

const centsToNumber = (c: bigint) => Number(c) / 100

/**
 * `totalCents` split over `weights` in proportion, in whole cents, adding
 * up exactly: each share is rounded down and the cents left over go to the
 * largest remainders (earlier piece first on a tie).
 */
export function splitCents(totalCents: bigint, weights: readonly bigint[]): bigint[] {
  const sum = weights.reduce((s, w) => s + w, BigInt(0))
  if (weights.length === 0) return []
  if (sum <= BigInt(0)) return splitCents(totalCents, weights.map(() => BigInt(1)))
  const shares = weights.map((w) => (totalCents * w) / sum)
  const rem = weights.map((w, i) => ({ i, r: (totalCents * w) % sum }))
  let left = totalCents - shares.reduce((s, x) => s + x, BigInt(0))
  rem.sort((x, y) => (x.r === y.r ? x.i - y.i : x.r > y.r ? -1 : 1))
  for (const { i } of rem) {
    if (left <= BigInt(0)) break
    shares[i] += BigInt(1)
    left -= BigInt(1)
  }
  return shares
}

/** A piece row nothing was typed in (a spare row): left out. */
export function isBlankPiece(p: ReceiptPieceInput): boolean {
  return [p.description, p.weight, p.qty, p.listPrice].every((v) => v.trim() === '')
}

/** A group nothing was typed in yet (no rate, every row blank). */
export function isBlankGroup(g: ReceiptGroupInput): boolean {
  return g.rate.trim() === '' && g.groupGrams.trim() === '' && g.pieces.every(isBlankPiece)
}

/** One group's items with their costs, or the first thing wrong with it.
 *  Blank piece rows are left out. */
export function costGroup(g: ReceiptGroupInput): CostedGroup {
  const rate = toScaled(g.rate)
  if (rate == null) return { ok: false, error: 'rate' }
  if (g.pieces.every(isBlankPiece)) return { ok: false, error: 'noPieces' }

  // Expand quantities; keep each copy's weight (x 10^4) for the split.
  const rows: Array<{ base: Omit<ReceiptItem, 'cost'>; w: bigint | null }> = []
  for (let p = 0; p < g.pieces.length; p++) {
    const piece = g.pieces[p]
    if (isBlankPiece(piece)) continue
    if (piece.description.trim() === '') return { ok: false, error: 'description', piece: p }
    const w = piece.weight.trim() === '' ? null : toScaled(piece.weight)
    if (piece.weight.trim() !== '' && (w == null || w <= BigInt(0))) return { ok: false, error: 'weight', piece: p }
    if (g.pricing === 'gram' && w == null) return { ok: false, error: 'weightRequired', piece: p }
    const qty = piece.qty.trim() === '' ? 1 : Number(piece.qty)
    if (!Number.isInteger(qty) || qty < 1 || qty > RECEIPT_MAX_ITEMS) return { ok: false, error: 'qty', piece: p }
    const list = piece.listPrice.trim() === '' ? null : toScaled(piece.listPrice)
    if (piece.listPrice.trim() !== '' && list == null) return { ok: false, error: 'listPrice', piece: p }
    for (let k = 0; k < qty; k++) {
      rows.push({
        base: {
          piece: p,
          description: piece.description.trim(),
          category: piece.category,
          weightGrams: w == null ? null : Number(w) / 10_000,
          listPrice: list == null ? null : Math.round(Number(list) / 100) / 100,
        },
        w,
      })
    }
  }

  const weighed = rows.every((r) => r.w != null)
  const weighedGrams = weighed ? Number(rows.reduce((s, r) => s + (r.w ?? BigInt(0)), BigInt(0))) / 10_000 : null

  let cents: bigint[]
  if (g.pricing === 'piece') {
    const each = (rate + BigInt(50)) / BigInt(100) // ROUND(rate, 2) in cents
    cents = rows.map(() => each)
  } else if (g.pricing === 'gram') {
    cents = rows.map((r) => productCents(r.w!, rate))
  } else {
    const grams = toScaled(g.groupGrams)
    if (grams == null || grams <= BigInt(0)) return { ok: false, error: 'groupGrams' }
    const total = productCents(grams, rate)
    cents = splitCents(total, weighed ? rows.map((r) => r.w!) : rows.map(() => BigInt(1)))
  }

  const items = rows.map((r, i) => ({ ...r.base, cost: centsToNumber(cents[i]) }))
  const cost = centsToNumber(cents.reduce((s, c) => s + c, BigInt(0)))
  return { ok: true, items, cost, weighedGrams }
}
