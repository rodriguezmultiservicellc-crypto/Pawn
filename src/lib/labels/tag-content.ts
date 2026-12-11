/**
 * What goes on a tag. Pure — both renderers (PDF, ZPL) print exactly this.
 *
 * Tag text is kept language-neutral (trade codes and numbers: "14K YG",
 * "4.2g", "$1,250") because a 2-inch tag has no room for two languages.
 * The two worded labels (due date, cost) carry both, short.
 *
 * Never on a tag: cost in clear, consignor, anything about a pledgor.
 * Collateral tags carry the ticket number only. The one exception is the
 * repair ENVELOPE label (Eddy, 2026-11-27, a 3×5 thermal label): the
 * envelope holds the customer's own piece in the back room, so it may name
 * them and their phone (`customer` field, on by default) — it never goes on
 * a sales-floor tag. The pawn ticket envelope (2026-11-30) is the same kind
 * of label for the pledged items in the vault.
 */

import { encodeCost } from './cost-code'
import { collateralCode, pawnTicketCode, SKU_NUMBER_DIGITS } from './scan'
import type { BarcodePayload, TagFields, TagKind } from './templates'

export type TagContent = {
  kind: TagKind
  /** Data the barcode encodes. */
  barcode: string
  /** Human-readable code printed under the bars. */
  code: string
  /**
   * The printed code may grow into the tag's spare room (layout.ts): the
   * number a clerk reads to find a piece. Set on inventory tags.
   */
  bigCode?: boolean
  /** The big line: price on stock, null otherwise. */
  headline: string | null
  /** Small lines, in print order. Empty strings are dropped. */
  lines: string[]
  /** Long lines wrap (up to 3 rows) instead of being clipped: envelope labels. */
  wrap?: boolean
}

const METAL_CODES: Record<string, string> = {
  gold: 'YG',
  white_gold: 'WG',
  rose_gold: 'RG',
  platinum: 'PT',
  palladium: 'PD',
  silver: 'AG',
  tungsten: 'TUNG',
  titanium: 'TI',
  stainless_steel: 'SS',
  mixed: 'MIX',
}

export function metalLine(metal: string | null | undefined, karat: string | number | null | undefined): string {
  const k = karat == null ? '' : String(karat).trim().toUpperCase()
  const karatText = k && /^\d+(\.\d+)?$/.test(k) && Number(k) <= 24 ? `${k}K` : k
  const code = metal ? (METAL_CODES[metal] ?? '') : ''
  return [karatText, code].filter(Boolean).join(' ')
}

export function weightLine(grams: number | string | null | undefined): string {
  const g = grams == null ? NaN : Number(grams)
  if (!Number.isFinite(g) || g <= 0) return ''
  return `${Number(g.toFixed(2))}g`
}

export function priceLine(price: number | string | null | undefined): string | null {
  const p = price == null ? NaN : Number(price)
  if (!Number.isFinite(p) || p <= 0) return null
  const whole = Math.round(p * 100) % 100 === 0
  return p.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: 2,
  })
}

export type StoneSummaryRow = {
  count: number | null
  carat: number | string | null
  is_total_carat: boolean | null
}

export function stonesLine(stones: readonly StoneSummaryRow[]): string {
  let count = 0
  let carats = 0
  for (const s of stones) {
    const n = Math.max(0, Number(s.count ?? 0)) || 0
    count += n
    const ct = Number(s.carat ?? 0)
    if (Number.isFinite(ct) && ct > 0) carats += s.is_total_carat ? ct : ct * Math.max(n, 1)
  }
  if (count === 0 && carats === 0) return ''
  const ct = carats > 0 ? `${Number(carats.toFixed(2))}ct` : ''
  return [count > 0 ? `${count}st` : '', ct].filter(Boolean).join(' ')
}

export function shortText(s: string | null | undefined, max = 48): string {
  const t = (s ?? '').replace(/\s+/g, ' ').trim()
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`
}

/** M/D/YY from a YYYY-MM-DD calendar date — no timezone conversion. */
export function tagDate(isoDate: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate ?? '')
  if (!m) return ''
  return `${Number(m[2])}/${Number(m[3])}/${m[1].slice(2)}`
}

function on(fields: TagFields, f: keyof TagFields): boolean {
  return fields[f] === true
}

// ── Inventory ─────────────────────────────────────────────────────────────

export type InventoryTagSource = {
  sku: string
  sku_number: number | null
  /** The code the shop's previous system gave the piece, if any. */
  legacy_code?: string | null
  list_price: number | string | null
  metal: string | null
  karat: string | null
  weight_grams: number | string | null
  description: string
  cost_basis: number | string | null
  stones: readonly StoneSummaryRow[]
}

/**
 * The piece's own number as six digits ("003384"), or null when its SKU was
 * not made by the SKU trigger. The trigger writes <PREFIX>-###### from the
 * shop's one counter (INV-000123, or by category and metal: EAR-AU-003384,
 * patches/0067), so the digits alone name one piece of the shop. An item that
 * kept its own SKU text (sku_number 0) has no such number.
 */
export function inventoryShortNumber(item: Pick<InventoryTagSource, 'sku' | 'sku_number'>): string | null {
  const n = item.sku_number ?? 0
  if (!(n > 0)) return null
  const padded = String(n).padStart(SKU_NUMBER_DIGITS, '0')
  return item.sku.toUpperCase().endsWith(`-${padded}`) ? padded : null
}

/**
 * The 'number' payload encodes the digits only, when the piece has its own
 * number; otherwise (and with 'code') the full SKU. A scan of the digits is
 * resolved by sku_number (resolve.ts).
 */
export function inventoryBarcode(item: Pick<InventoryTagSource, 'sku' | 'sku_number'>, payload: BarcodePayload): string {
  return (payload === 'number' ? inventoryShortNumber(item) : null) ?? item.sku
}

/**
 * The number PRINTED on the tag for a person to read (Eddy, 2026-12-11: the
 * whole EAR-AU-003384 was too long and too small): the old code when the
 * layout asks for it and the piece has one, else what the barcode carries —
 * the six digits on a 'number' layout, the full SKU on a 'code' one.
 */
export function inventoryCodeText(
  item: Pick<InventoryTagSource, 'sku' | 'sku_number' | 'legacy_code'>,
  payload: BarcodePayload,
  legacyFirst: boolean,
): string {
  const legacy = (item.legacy_code ?? '').trim()
  if (legacyFirst && legacy) return legacy
  return inventoryBarcode(item, payload)
}

export function buildInventoryTag(args: {
  item: InventoryTagSource
  fields: TagFields
  payload: BarcodePayload
  costCodeWord: string | null
  shopName: string | null
}): TagContent {
  const { item, fields } = args
  const lines: string[] = []
  if (on(fields, 'metal') || on(fields, 'weight')) {
    lines.push(
      [on(fields, 'metal') ? metalLine(item.metal, item.karat) : '', on(fields, 'weight') ? weightLine(item.weight_grams) : '']
        .filter(Boolean)
        .join(' · '),
    )
  }
  if (on(fields, 'stones')) lines.push(stonesLine(item.stones))
  if (on(fields, 'description')) lines.push(shortText(item.description))
  if (on(fields, 'cost_code')) {
    const coded = encodeCost(Number(item.cost_basis ?? 0), args.costCodeWord)
    if (coded) lines.push(coded)
  }
  if (on(fields, 'shop_name') && args.shopName) lines.push(shortText(args.shopName, 32))
  return {
    kind: 'inventory',
    barcode: inventoryBarcode(item, args.payload),
    code: inventoryCodeText(item, args.payload, on(fields, 'legacy_code')),
    bigCode: true,
    headline: on(fields, 'price') ? priceLine(item.list_price) : null,
    lines: lines.filter(Boolean),
  }
}

// ── Pawn collateral ───────────────────────────────────────────────────────

export type CollateralTagSource = {
  ticket_number: string
  /** 0-based, as stored in loan_collateral_items.position. */
  position: number
  description: string
  metal_type: string | null
  karat: number | null
  weight_grams: number | string | null
  due_date: string | null
}

export function buildCollateralTag(args: { item: CollateralTagSource; fields: TagFields }): TagContent {
  const { item, fields } = args
  const code = collateralCode(item.ticket_number, item.position)
  const lines: string[] = []
  const mw = [on(fields, 'metal') ? metalLine(item.metal_type, item.karat) : '', on(fields, 'weight') ? weightLine(item.weight_grams) : '']
    .filter(Boolean)
    .join(' · ')
  lines.push(mw)
  if (on(fields, 'description')) lines.push(shortText(item.description))
  if (on(fields, 'due_date') && item.due_date) lines.push(`Due/Vence ${tagDate(item.due_date)}`)
  return { kind: 'collateral', barcode: code, code, headline: null, lines: lines.filter(Boolean) }
}

// ── Pawn ticket envelope ──────────────────────────────────────────────────

export type PawnEnvelopeSource = {
  ticket_number: string
  due_date: string | null
  customer_name: string | null
  customer_phone: string | null
  items: ReadonlyArray<{
    description: string
    metal_type: string | null
    karat: string | number | null
    weight_grams: number | string | null
  }>
}

/**
 * The pawn ticket envelope (Eddy, 2026-11-30, a 3×5 label like the repair
 * envelope): ticket number + barcode (scans to the ticket), the customer
 * (big), their phone, the due date, each item with metal and weight, the
 * shop name. Never the loan amount.
 */
export function buildPawnEnvelopeTag(args: {
  item: PawnEnvelopeSource
  fields: TagFields
  shopName?: string | null
}): TagContent {
  const { item, fields } = args
  const lines: string[] = []
  const customer = on(fields, 'customer')
  if (customer && item.customer_phone) lines.push(item.customer_phone)
  if (on(fields, 'due_date') && item.due_date) lines.push(`Due/Vence ${tagDate(item.due_date)}`)
  item.items.forEach((it, i) => {
    const n = item.items.length > 1 ? `${i + 1}. ` : ''
    const parts = [
      on(fields, 'description') ? it.description.trim() : '',
      on(fields, 'metal') ? metalLine(it.metal_type, it.karat) : '',
      on(fields, 'weight') ? weightLine(it.weight_grams) : '',
    ].filter(Boolean)
    if (parts.length > 0) lines.push(shortText(`${n}${parts.join(' · ')}`, 160))
  })
  if (on(fields, 'shop_name') && args.shopName) lines.push(shortText(args.shopName, 40))
  return {
    kind: 'pawn',
    barcode: pawnTicketCode(item.ticket_number),
    code: item.ticket_number,
    headline: customer && item.customer_name ? shortText(item.customer_name, 40) : null,
    lines: lines.filter(Boolean),
    wrap: true,
  }
}

// ── Repair ────────────────────────────────────────────────────────────────

export type RepairTagSource = {
  ticket_number: string
  title: string
  promised_date: string | null
  customer_name: string | null
  customer_phone: string | null
  /** The ticket's items (title + work needed); empty = print the title. */
  items: ReadonlyArray<{ title: string; work_needed: string | null }>
}

/**
 * The repair envelope: ticket number + barcode, the customer (big), their
 * phone, the promised date, each item with its work, the shop name.
 */
export function buildRepairTag(args: {
  item: RepairTagSource
  fields: TagFields
  shopName?: string | null
}): TagContent {
  const { item, fields } = args
  const lines: string[] = []
  const customer = on(fields, 'customer')
  if (customer && item.customer_phone) lines.push(item.customer_phone)
  if (on(fields, 'due_date') && item.promised_date) lines.push(`Due/Listo ${tagDate(item.promised_date)}`)
  if (on(fields, 'description')) {
    if (item.items.length === 0) lines.push(shortText(item.title, 120))
    item.items.forEach((li, i) => {
      const n = item.items.length > 1 ? `${i + 1}. ` : ''
      const work = li.work_needed?.trim() ? ` — ${li.work_needed.trim()}` : ''
      lines.push(shortText(`${n}${li.title}${work}`, 160))
    })
  }
  if (on(fields, 'shop_name') && args.shopName) lines.push(shortText(args.shopName, 40))
  return {
    kind: 'repair',
    barcode: item.ticket_number,
    code: item.ticket_number,
    headline: customer && item.customer_name ? shortText(item.customer_name, 40) : null,
    lines: lines.filter(Boolean),
    wrap: true,
  }
}
