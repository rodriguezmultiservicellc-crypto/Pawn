/**
 * Card payments over a limit need the customer's ID (patches/0284; Eddy,
 * 2026-12-16: "to prevent chargebacks and if there is a chargeback we have
 * proof of the customer"). Pure — the browser may import it.
 *
 *   settings.card_id_min_amount       a counter CARD payment of this amount or
 *                                     more needs a customer whose ID is on
 *                                     file and current. NULL = off.
 *   settings.card_details_min_amount  from this amount the customer's phone
 *                                     and full address too. NULL = off.
 *
 * Only what goes on the CARD counts (the reader, the card machine, a payment
 * type whose base is card) — cash beside it never does. Every amount is
 * compared in whole cents.
 *
 * The server (card-id-server.ts) answers a refusal as ONE code string the
 * screens hand to <CardIdNotice>: `card_id_required|<kind>|<cents>|<customer
 * or ->|<missing,…>` — built and read only here.
 */

export const CARD_ID_KINDS = ['sale', 'layaway', 'loan', 'repair'] as const
export type CardIdKind = (typeof CARD_ID_KINDS)[number]

export const CARD_ID_OVERRIDE_MINUTES = 30
export const CARD_ID_REASON_MAX = 500

export type CardIdLimits = { idCents: number | null; detailsCents: number | null }

/** The customer columns the check reads (and the evidence keeps). */
export const CARD_ID_CUSTOMER_COLUMNS =
  'id, first_name, last_name, phone, email, address1, address2, city, state, zip, id_type, id_number, id_state, id_expiry'

export type CardIdCustomer = {
  id: string
  first_name: string | null
  last_name: string | null
  phone: string | null
  email: string | null
  address1: string | null
  address2: string | null
  city: string | null
  state: string | null
  zip: string | null
  id_type: string | null
  id_number: string | null
  id_state: string | null
  id_expiry: string | null
}

/** What can be missing. `customer` = no customer on the payment at all. */
export const CARD_ID_MISSING = ['customer', 'id_number', 'id_expiry', 'id_expired', 'phone', 'address'] as const
export type CardIdMissing = (typeof CARD_ID_MISSING)[number]

const filled = (v: string | null | undefined) => !!v && v.trim() !== ''

/** Dollars (number or "12.34") → whole cents; NaN for anything else. */
export function toCents(v: number | string | null | undefined): number {
  if (v === null || v === undefined || v === '') return NaN
  const n = typeof v === 'number' ? v : Number(String(v).trim())
  return Number.isFinite(n) ? Math.round(n * 100) : NaN
}

/** settings row → limits (a non-positive or unreadable amount = off). */
export function limitsOf(row: { card_id_min_amount: number | string | null; card_details_min_amount: number | string | null } | null): CardIdLimits {
  const id = toCents(row?.card_id_min_amount ?? null)
  const details = toCents(row?.card_details_min_amount ?? null)
  const idCents = Number.isFinite(id) && id > 0 ? id : null
  return { idCents, detailsCents: idCents != null && Number.isFinite(details) && details > 0 ? details : null }
}

export type CardIdNeed = 'none' | 'id' | 'details'

/** What a card payment of `cardCents` needs under these limits. */
export function cardIdNeed(cardCents: number, limits: CardIdLimits): CardIdNeed {
  if (!(cardCents > 0) || limits.idCents == null || cardCents < limits.idCents) return 'none'
  if (limits.detailsCents != null && cardCents >= limits.detailsCents) return 'details'
  return 'id'
}

/** What the customer's record lacks for that need (empty = fine). `today` = the shop's day. */
export function cardIdMissing(need: CardIdNeed, customer: CardIdCustomer | null, today: string): CardIdMissing[] {
  if (need === 'none') return []
  if (!customer) return ['customer']
  const out: CardIdMissing[] = []
  if (!filled(customer.id_number)) out.push('id_number')
  if (!filled(customer.id_expiry)) out.push('id_expiry')
  else if (customer.id_expiry! < today) out.push('id_expired')
  if (need === 'details') {
    if (!filled(customer.phone)) out.push('phone')
    if (!filled(customer.address1) || !filled(customer.city) || !filled(customer.state) || !filled(customer.zip)) out.push('address')
  }
  return out
}

/** The evidence kept for a chargeback: the customer and their ID as they were. */
export function cardIdEvidence(customer: CardIdCustomer, extra: { idScanPaths: string[] }): Record<string, unknown> {
  return {
    customer_name: [customer.first_name, customer.last_name].filter(filled).join(' ') || null,
    id_type: customer.id_type,
    id_number: customer.id_number,
    id_state: customer.id_state,
    id_expiry: customer.id_expiry,
    phone: customer.phone,
    email: customer.email,
    address: [customer.address1, customer.address2, customer.city, customer.state, customer.zip].filter(filled).join(', ') || null,
    id_scan_paths: extra.idScanPaths,
  }
}

/** The card part of a list of tender lines (`isCard` decides per line). */
export function cardCentsOf<T>(lines: ReadonlyArray<T>, isCard: (l: T) => boolean, amountOf: (l: T) => number | string): number {
  let sum = 0
  for (const l of lines) {
    if (!isCard(l)) continue
    const c = toCents(amountOf(l))
    if (Number.isFinite(c) && c > 0) sum += c
  }
  return sum
}

/**
 * The card part of planned tender lines (planTenders: a card machine slip or a
 * payment type whose base is card has method 'card'), in dollars.
 */
export function cardPartOf(lines: ReadonlyArray<{ method: string; amount: number | string }>): number {
  return cardCentsOf(lines, (l) => l.method === 'card', (l) => l.amount) / 100
}

/**
 * What New sale's Charge popup puts on a card, for the check BEFORE the sale
 * is written (the server checks the real amount again). `total` = the cart
 * total; `credit` = store credit spent first; `tendersJson` = the split's
 * lines ([{ method, amount }]); `onReader` = the reader takes what is left.
 */
export function shownCardAmount(args: { total: number; credit: number; tender: 'cash' | 'card' | 'split' | 'reader'; tendersJson?: string }): number {
  const due = Math.max(0, Math.round((args.total - args.credit) * 100))
  if (args.tender === 'cash') return 0
  if (args.tender === 'card') return due / 100
  let lines: Array<{ method: string; amount: number | string }> = []
  try {
    const parsed: unknown = args.tendersJson ? JSON.parse(args.tendersJson) : []
    if (Array.isArray(parsed)) lines = parsed.filter((l): l is { method: string; amount: number | string } => !!l && typeof l === 'object' && 'method' in l)
  } catch {
    lines = []
  }
  const card = cardCentsOf(lines, (l) => l.method === 'card', (l) => l.amount)
  if (args.tender === 'split') return card / 100
  const typed = cardCentsOf(lines, () => true, (l) => l.amount)
  return (Math.max(0, due - typed) + card) / 100
}

// ── The refusal code ────────────────────────────────────────────────────────

export type CardIdRefusal = {
  kind: CardIdKind
  cents: number
  customerId: string | null
  missing: CardIdMissing[]
  need: Exclude<CardIdNeed, 'none'>
}

const CODE = 'card_id_required'

export function cardIdRefusalCode(r: CardIdRefusal): string {
  return [CODE, r.kind, String(r.cents), r.customerId ?? '-', r.missing.join(','), r.need].join('|')
}

export function parseCardIdRefusal(code: string | null | undefined): CardIdRefusal | null {
  if (!code || !code.startsWith(CODE + '|')) return null
  const [, kind, cents, customer, missing, need] = code.split('|')
  if (!(CARD_ID_KINDS as ReadonlyArray<string>).includes(kind)) return null
  const c = Number(cents)
  if (!Number.isInteger(c) || c <= 0) return null
  const ms = (missing ?? '').split(',').filter((m): m is CardIdMissing => (CARD_ID_MISSING as ReadonlyArray<string>).includes(m))
  return {
    kind: kind as CardIdKind,
    cents: c,
    customerId: customer && customer !== '-' ? customer : null,
    missing: ms,
    need: need === 'details' ? 'details' : 'id',
  }
}

export function isCardIdRefusal(code: string | null | undefined): boolean {
  return parseCardIdRefusal(code) != null
}

/**
 * For a screen's error text: a card ID refusal stays its code (the error box
 * shows <CardIdNotice> for it), anything else is the translated text.
 */
export function cardIdOr(code: string | null | undefined, text: string): string {
  return code && isCardIdRefusal(code) ? code : text
}

/**
 * Does an override cover this payment? Same kind, the same customer (or none
 * on both), an amount up to the one approved, unused, under 30 minutes old.
 */
export function overrideCovers(
  o: { kind: string; customer_id: string | null; card_amount: number | string; used_at: string | null; created_at: string },
  p: { kind: CardIdKind; customerId: string | null; cents: number },
  nowMs: number,
): boolean {
  if (o.used_at) return false
  if (o.kind !== p.kind) return false
  if ((o.customer_id ?? null) !== (p.customerId ?? null)) return false
  if (toCents(o.card_amount) < p.cents) return false
  return nowMs - Date.parse(o.created_at) <= CARD_ID_OVERRIDE_MINUTES * 60_000
}
