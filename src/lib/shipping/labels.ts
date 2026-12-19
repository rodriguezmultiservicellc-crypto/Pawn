/**
 * Shipping labels — the vocabulary and the pure rules (patches/0339; rule 92).
 * No database, no fetch: shared by the actions, the webhook and the screens,
 * so a status, an address check or a price is never worked out two ways.
 * The status list is also the CHECK of 0339 — change both.
 */

export const LABEL_STATUSES = [
  'rated', // rates fetched, nothing bought
  'purchasing', // claimed by a buy in flight
  'purchased', // bought, not scanned yet
  'in_transit',
  'delivered',
  'returned',
  'failure',
  'refund_requested', // void asked; the carrier refunds over days
  'voided', // refund confirmed
] as const
export type LabelStatus = (typeof LABEL_STATUSES)[number]

export function isLabelStatus(v: unknown): v is LabelStatus {
  return typeof v === 'string' && (LABEL_STATUSES as ReadonlyArray<string>).includes(v)
}

/** A label that was bought (it has a tracking number and cost money). */
export function isBought(status: string): boolean {
  return status !== 'rated' && status !== 'purchasing'
}

/** Only an UNUSED label can be voided: bought, not moving yet, no refund asked. */
export function canVoid(row: { status: string; refund_status?: string | null }): boolean {
  return row.status === 'purchased' && !row.refund_status
}

/** A bought label that may go on a sale (its money is the customer's to pay). */
export function canRingUp(row: { status: string; total_charged: number | null }, onSale: boolean): boolean {
  return isBought(row.status) && row.status !== 'refund_requested' && row.status !== 'voided'
    && row.total_charged != null && row.total_charged > 0 && !onSale
}

/**
 * EasyPost tracker status → the label's status. pre_transit / unknown keep it
 * at 'purchased'; an unknown word answers null (keep what it was).
 * https://docs.easypost.com/docs/trackers
 */
export function statusFromTracker(trackerStatus: string | null | undefined): LabelStatus | null {
  switch ((trackerStatus || '').toLowerCase()) {
    case 'in_transit':
    case 'out_for_delivery':
    case 'available_for_pickup':
      return 'in_transit'
    case 'delivered':
      return 'delivered'
    case 'return_to_sender':
      return 'returned'
    case 'failure':
    case 'error':
      return 'failure'
    case 'pre_transit':
    case 'unknown':
    case '':
      return 'purchased'
    default:
      return null
  }
}

/** What a shipment says, as the label's status. `current` = the row's status now. */
export function statusFromShipment(
  current: string,
  s: { postage_label?: unknown; refund_status?: string | null; tracker?: { status?: string | null } | null },
): LabelStatus {
  const refund = (s.refund_status || '').toLowerCase()
  if (refund === 'refunded') return 'voided'
  if (refund === 'submitted') return 'refund_requested'
  if (!s.postage_label) return 'rated'
  const fromTracker = statusFromTracker(s.tracker?.status)
  if (fromTracker) return fromTracker
  return isLabelStatus(current) && isBought(current) ? current : 'purchased'
}

export const LABEL_FORMATS = ['PDF', 'ZPL'] as const
export type LabelFormat = (typeof LABEL_FORMATS)[number]
export function labelFormat(v: unknown): LabelFormat {
  return v === 'ZPL' ? 'ZPL' : 'PDF'
}

// ── Money (whole cents) ───────────────────────────────────────────────────

/** Dollars (number or text) → cents; null when it is not a number. */
export function moneyToCents(v: unknown): number | null {
  const n = typeof v === 'string' ? (v.trim() === '' ? NaN : Number(v)) : typeof v === 'number' ? v : NaN
  return Number.isFinite(n) ? Math.round(n * 100) : null
}

/** What the customer pays: the carrier's price + the markup, in cents. */
export function labelTotalCents(costCents: number, markupCents: number): number {
  return costCents + markupCents
}

export const MARKUP_MAX_CENTS = 100_000

/** A markup the clerk typed: never negative, below the default only with the permission. */
export function markupVerdict(
  markupCents: number | null,
  defaultCents: number,
  mayGoBelow: boolean,
): 'ok' | 'invalid' | 'below_default' {
  if (markupCents == null || markupCents < 0 || markupCents > MARKUP_MAX_CENTS) return 'invalid'
  if (markupCents < defaultCents && !mayGoBelow) return 'below_default'
  return 'ok'
}

// ── The package ───────────────────────────────────────────────────────────

/** Weight typed as lb + oz → ounces (EasyPost's unit), one decimal. */
export function toOunces(lb: unknown, oz: unknown): number {
  const v = (Number(lb) || 0) * 16 + (Number(oz) || 0)
  return Math.round(v * 10) / 10
}

/** USPS stops at 70 lb, UPS at 150 lb — the larger is the outer bound. */
export const MAX_WEIGHT_OZ = 150 * 16
export const MAX_DIMENSION_IN = 120

export type Parcel = { weight: number; length?: number; width?: number; height?: number }

/** The package, checked: weight 0.1 oz … 150 lb; the three sizes all or none, each ≤ 120 in. */
export function cleanParcel(input: { weightOz: unknown; length?: unknown; width?: unknown; height?: unknown }): Parcel | null {
  const weight = Math.round(Number(input.weightOz) * 10) / 10
  if (!(weight > 0) || weight > MAX_WEIGHT_OZ) return null
  const dims = [input.length, input.width, input.height].map((v) =>
    v == null || v === '' || Number(v) === 0 ? null : Math.round(Number(v) * 100) / 100,
  )
  if (dims.every((d) => d == null)) return { weight }
  if (dims.some((d) => d == null || !(d > 0) || d > MAX_DIMENSION_IN)) return null
  return { weight, length: dims[0]!, width: dims[1]!, height: dims[2]! }
}

export type BoxPreset = { name: string; length: number; width: number; height: number }

/** Saved boxes, cleaned: a name and three sizes 0 < x ≤ 120, at most 30. */
export function parseBoxPresets(v: unknown): BoxPreset[] {
  if (!Array.isArray(v)) return []
  const out: BoxPreset[] = []
  for (const r of v) {
    const o = (r ?? {}) as Record<string, unknown>
    const name = String(o.name ?? '').trim().slice(0, 60)
    const [length, width, height] = [o.length, o.width, o.height].map((x) => Math.round(Number(x) * 100) / 100)
    const ok = (x: number) => x > 0 && x <= MAX_DIMENSION_IN
    if (!name || !ok(length) || !ok(width) || !ok(height)) continue
    out.push({ name, length, width, height })
  }
  return out.slice(0, 30)
}

// ── Addresses ─────────────────────────────────────────────────────────────

export type LabelAddress = {
  name: string
  company: string
  street1: string
  street2: string
  city: string
  state: string
  zip: string
  phone: string
  email: string
}

export const EMPTY_ADDRESS: LabelAddress = { name: '', company: '', street1: '', street2: '', city: '', state: '', zip: '', phone: '', email: '' }

/** Trimmed, cut to size; state upper-case; phone digits (and +) only. */
export function cleanAddress(a: Partial<Record<keyof LabelAddress, unknown>> | null | undefined): LabelAddress {
  const s = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max)
  return {
    name: s(a?.name, 100),
    company: s(a?.company, 100),
    street1: s(a?.street1, 100),
    street2: s(a?.street2, 100),
    city: s(a?.city, 60),
    state: s(a?.state, 2).toUpperCase(),
    zip: s(a?.zip, 10),
    phone: s(a?.phone, 30).replace(/[^\d+]/g, ''),
    email: s(a?.email, 120),
  }
}

/** Enough to ship to: a name or company, a street, a city, a 2-letter state, a ZIP. */
export function addressComplete(a: LabelAddress): boolean {
  return !!(a.name || a.company) && !!a.street1 && !!a.city && /^[A-Z]{2}$/.test(a.state) && /^\d{5}(-?\d{4})?$/.test(a.zip)
}

// ── Rates ─────────────────────────────────────────────────────────────────

export type RateView = { id: string; carrier: string; service: string; costCents: number; deliveryDays: number | null }

/** EasyPost's rates, cheapest first; a rate that is not a price is left out. */
export function rateViews(
  rates: ReadonlyArray<{ id: string; carrier: string; service: string; rate: string; delivery_days?: number | null; est_delivery_days?: number | null }> | undefined,
): RateView[] {
  return (rates || [])
    .map((r) => ({
      id: r.id,
      carrier: r.carrier,
      service: r.service,
      costCents: moneyToCents(r.rate) ?? -1,
      deliveryDays: r.delivery_days ?? r.est_delivery_days ?? null,
    }))
    .filter((r) => r.costCents >= 0)
    .sort((a, b) => a.costCents - b.costCents)
}

/** The sale line's words: "Shipping label — USPS Priority 9400…". */
export function saleLineDescription(carrier: string | null, service: string | null, tracking: string | null): string {
  const what = [carrier, service].filter(Boolean).join(' ')
  return ['Shipping label', what, tracking].filter(Boolean).join(' — ').slice(0, 200)
}

/** EasyPost keys say their mode: EZTK… = test, anything else = production. */
export function keyMode(key: string): 'test' | 'production' {
  return key.startsWith('EZTK') ? 'test' : 'production'
}

/** The shipment's reference on EasyPost's invoice: tells Sol's labels apart from Luna Azul's. */
export function shipmentReference(labelId: string): string {
  return `sol:${labelId}`
}

export const LABEL_ERRORS = [
  'not_enabled',
  'not_configured',
  'customer_required',
  'customer_blocked',
  'invalid_to',
  'invalid_from',
  'invalid_parcel',
  'no_rates',
  'rate_not_found',
  'already_buying',
  'buy_failed',
  'bought_not_saved',
  'markup_invalid',
  'markup_below_default',
  'void_not_allowed',
  'void_failed',
  'not_found',
  'carrier_error',
  'save_failed',
  'not_ringable',
  'already_rung',
  'no_open_register',
  'failed',
] as const
export type LabelError = (typeof LABEL_ERRORS)[number]
