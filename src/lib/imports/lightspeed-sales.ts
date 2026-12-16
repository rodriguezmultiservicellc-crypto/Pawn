/**
 * Lightspeed Retail (X-Series) SALES export → Sol Jewelry Suite sales (patches/0145).
 * Pure logic, no I/O: the route parses the CSV, loads what was imported
 * before and the shop's own sales, calls mapLightspeedSales(), and hands the
 * batches to sales_import_lightspeed().
 *
 * The export is one row per thing, in receipt order:
 *   Sale       the receipt: Date, Receipt Number, customer, Subtotal /
 *              Sales Tax / Total, Register, User, Status
 *   Sale Line  each line under it (Quantity, Subtotal, Sales Tax, Discount,
 *              Details = "<product> / <variant>")
 *   Payment    each payment under it, with ITS OWN Date (a layaway is paid
 *              over weeks); cash change is a negative Cash row
 * Dates are the shop's wall clock.
 *
 * What comes in, LOCKED, keyed by legacy_ref
 * 'lightspeed:<register>:<receipt>:<YYYY-MM-DD HH:MM:SS>' — receipt numbers
 * restart per register (the online register has its own) AND Lightspeed
 * reused numbers, even on the same day (1644 on 2024-03-23 and 2024-03-29;
 * 1626 twice on 2024-03-23). The moment a receipt was rung stays on it. The sale
 * number is the receipt number; a repeat within a register gets -2, -3 in
 * date order (sales_import_lightspeed also steps past a number already
 * taken, for a file that does not start at the beginning):
 *   CLOSED            → completed (a refund is a completed sale with negative
 *                       lines and a negative payment)
 *   LAYBY_CLOSED      → completed layaway, completed on its last payment
 *   ONACCOUNT_CLOSED  → completed, on its last payment
 *   VOIDED            → voided, never completed (not in the tax report)
 *   LAYBY             → a LIVE Sol Jewelry Suite layaway (patches/0148): customer
 *                       matched or created, payments so far, the shop's
 *                       default terms from the day it was opened
 * What waits (still moving in Lightspeed; a later import brings it in once
 * it closes): ONACCOUNT, SAVED (parked), AWAITING_* (online orders not
 * shipped / picked up), anything unknown.
 *
 * A receipt imported as completed that the file now shows VOIDED is voided
 * here too (toVoid). A layaway that MOVED here is kept in step while the shop
 * tests (patches/0149): payments taken in Lightspeed since are added, a
 * layaway voided there is cancelled (layawaySync); anything else that differs
 * is only reported. Nothing else about an imported sale ever changes.
 *
 * Lines never point at inventory: Lightspeed's stock came in through the
 * inventory import as what was ON HAND, so a sold piece is not there.
 */

import { wallClockToUtc } from '@/lib/jurisdictions/rules'

export const LIGHTSPEED_SALES_SOURCE = 'lightspeed'

const REQUIRED_HEADERS = [
  'Date', 'Receipt Number', 'Line Type', 'Customer Code', 'Customer Name', 'Note',
  'Quantity', 'Subtotal', 'Sales Tax', 'Discount', 'Total', 'Paid', 'Details',
  'Register', 'User', 'Status',
] as const

/** How close a Lightspeed receipt and a Sol Jewelry Suite sale must be to look like one sale rung twice. */
export const DOUBLE_RING_MINUTES = 15

export type SalesHeaderCheck = { ok: true } | { ok: false; missing: string[] }

export function checkLightspeedSalesHeaders(headers: string[]): SalesHeaderCheck {
  const set = new Set(headers)
  const missing = REQUIRED_HEADERS.filter((h) => !set.has(h))
  return missing.length ? { ok: false, missing: [...missing] } : { ok: true }
}

// ── helpers ──────────────────────────────────────────────────────────────

const r4 = (x: number): number => Math.round(x * 10000) / 10000

function num(v: string | undefined): number {
  const t = (v ?? '').trim().replace(/[$,]/g, '')
  if (t === '') return 0
  const n = Number(t)
  return Number.isFinite(n) ? n : 0
}

function text(v: string | undefined): string {
  return (v ?? '').replace(/\s+/g, ' ').trim()
}

function clip(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`
}

const WALL_CLOCK = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)/

/** Register name → the slug in legacy_ref ('Main Register' → 'main-register'). */
export function registerSlug(register: string): string {
  return text(register).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'register'
}

function isOnlineRegister(register: string): boolean {
  return /online|web|e-?com/i.test(register)
}

function initials(register: string): string {
  return text(register).split(' ').filter(Boolean).map((w) => w[0]!.toUpperCase()).join('').slice(0, 4) || 'R'
}

/** Lightspeed's tender name → Sol Jewelry Suite's payment method (the name is kept in the payment's notes). */
export function paymentMethodOf(tender: string): 'cash' | 'card' | 'transfer' | 'other' {
  const t = tender.toLowerCase()
  if (t === 'cash') return 'cash'
  if (/lightspeed payments|card|credit card|debit|visa|master|amex|discover/.test(t) && !/store credit/.test(t)) return 'card'
  if (/transfer|zelle|ach|wire/.test(t)) return 'transfer'
  // Store credit (Lightspeed's, not Sol Jewelry Suite's ledger), SNAP / Acima
  // financing, gift cards, anything new.
  return 'other'
}

// ── grouping ─────────────────────────────────────────────────────────────

export type LsLine = { quantity: number; subtotal: number; tax: number; discount: number; details: string }
export type LsPayment = { date: string; time: string; amount: number; tender: string }
export type LsReceipt = {
  date: string
  time: string
  receipt: string
  register: string
  status: string
  customerCode: string
  customerName: string
  note: string
  user: string
  subtotal: number
  tax: number
  total: number
  lines: LsLine[]
  payments: LsPayment[]
}

/** Rows → receipts. Lines and payments belong to the Sale row above them. */
export function groupReceipts(rows: Array<Record<string, string>>): { receipts: LsReceipt[]; invalidRows: number } {
  const receipts: LsReceipt[] = []
  let cur: LsReceipt | null = null
  let invalidRows = 0
  for (const row of rows) {
    const type = text(row['Line Type'])
    const when = WALL_CLOCK.exec(text(row.Date))
    if (type === 'Sale') {
      const receipt = text(row['Receipt Number'])
      if (!when || !receipt) { cur = null; invalidRows++; continue }
      cur = {
        date: when[1]!,
        time: when[2]!,
        receipt,
        register: text(row.Register) || 'Register',
        status: text(row.Status).toUpperCase(),
        customerCode: text(row['Customer Code']),
        customerName: text(row['Customer Name']),
        note: (row.Note ?? '').trim(),
        user: text(row.User),
        subtotal: num(row.Subtotal),
        tax: num(row['Sales Tax']),
        total: num(row.Total),
        lines: [],
        payments: [],
      }
      receipts.push(cur)
    } else if (type === 'Sale Line') {
      if (!cur) { invalidRows++; continue }
      cur.lines.push({
        quantity: num(row.Quantity),
        subtotal: num(row.Subtotal),
        tax: num(row['Sales Tax']),
        discount: num(row.Discount),
        details: text(row.Details),
      })
    } else if (type === 'Payment') {
      if (!cur || !when) { invalidRows++; continue }
      cur.payments.push({ date: when[1]!, time: when[2]!, amount: num(row.Paid), tender: text(row.Details) || 'Other' })
    } else {
      invalidRows++
    }
  }
  return { receipts, invalidRows }
}

// ── mapping ──────────────────────────────────────────────────────────────

export type ImportSaleItem = {
  position: number
  description: string
  quantity: number
  unit_price: number
  line_discount: number
  line_total: number
  tax_amount: number
}
export type ImportSalePayment = {
  legacy_ref: string
  amount: number
  payment_method: 'cash' | 'card' | 'transfer' | 'other'
  notes: string
  occurred_at: string
}
/** One element of sales_import_lightspeed()'s p_sales. */
export type ImportSale = {
  legacy_ref: string
  sale_number: string
  sale_kind: 'retail' | 'layaway'
  status: 'completed' | 'voided'
  channel: 'counter' | 'online'
  subtotal: number
  tax_amount: number
  tax_rate: number
  total: number
  paid_total: number
  counterparty_name: string
  notes: string
  created_at: string
  completed_at: string | null
  voided_at: string | null
  void_reason: string | null
  items: ImportSaleItem[]
  payments: ImportSalePayment[]
}

export function mapLines(lines: LsLine[]): ImportSaleItem[] {
  return lines.map((l, i) => {
    const q = l.quantity
    // Lightspeed's Subtotal is what the line sold for; Discount is list
    // price less that (negative when sold above a $0 list price, as "The
    // Basics" always is). Only a real markdown on a sold line is a discount.
    const markdown = q > 0 && l.discount > 0 ? l.discount : 0
    const gross = l.subtotal + markdown
    return {
      position: i,
      description: clip(l.details || 'Item', 500),
      quantity: r4(q),
      unit_price: r4(q !== 0 ? gross / q : gross),
      line_discount: r4(markdown),
      line_total: r4(l.subtotal),
      tax_amount: r4(l.tax),
    }
  })
}

/**
 * Payments netted per tender and moment (cash handed over and its change
 * are one payment), zeros dropped, in the order they were taken.
 */
export function mapPayments(saleRef: string, payments: LsPayment[], timezone: string): ImportSalePayment[] {
  const groups = new Map<string, { p: LsPayment; amount: number }>()
  for (const p of payments) {
    const key = `${p.tender}|${p.date} ${p.time}`
    const g = groups.get(key)
    if (g) g.amount += p.amount
    else groups.set(key, { p, amount: p.amount })
  }
  const out: ImportSalePayment[] = []
  const sorted = [...groups.values()].sort((a, b) =>
    `${a.p.date} ${a.p.time}`.localeCompare(`${b.p.date} ${b.p.time}`))
  for (const g of sorted) {
    const amount = r4(g.amount)
    if (Math.abs(amount) < 0.00005) continue
    out.push({
      legacy_ref: `${saleRef}:pay:${out.length + 1}`,
      amount,
      payment_method: paymentMethodOf(g.p.tender),
      notes: clip(`Lightspeed: ${g.p.tender}`, 200),
      occurred_at: wallClockToUtc(g.p.date, g.p.time, timezone),
    })
  }
  return out
}

const IMPORTED_STATUSES = new Set(['CLOSED', 'LAYBY_CLOSED', 'ONACCOUNT_CLOSED', 'VOIDED'])

/** A Lightspeed key back to what staff look for: the receipt number and the day it was rung. */
export function lightspeedReceiptOf(legacyRef: string | null | undefined): { receipt: string; date: string } | null {
  const m = /^lightspeed:[^:]+:([^:]+):(\d{4}-\d{2}-\d{2})/.exec(legacyRef ?? '')
  return m ? { receipt: m[1]!, date: m[2]! } : null
}

/** The receipt's key: register, receipt number and the moment it was rung. */
export function legacyRefOf(r: Pick<LsReceipt, 'register' | 'receipt' | 'date' | 'time'>): string {
  const time = r.time.length === 5 ? `${r.time}:00` : r.time
  return `lightspeed:${registerSlug(r.register)}:${r.receipt}:${r.date} ${time}`
}

/**
 * The n-th use of a receipt number within a register, in date order, among
 * the receipts that are imported, open layaways included (a parked snapshot
 * of the same receipt does not count). 1 = the number as is.
 */
function repeatSuffixes(receipts: LsReceipt[]): Map<LsReceipt, number> {
  const byNumber = new Map<string, LsReceipt[]>()
  for (const r of receipts) {
    if (!IMPORTED_STATUSES.has(r.status) && r.status !== 'LAYBY') continue
    const k = `${registerSlug(r.register)}|${r.receipt}`
    byNumber.set(k, [...(byNumber.get(k) ?? []), r])
  }
  const out = new Map<LsReceipt, number>()
  for (const list of byNumber.values()) {
    if (list.length < 2) continue
    list
      .slice()
      .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`))
      .forEach((r, i) => out.set(r, i + 1))
  }
  return out
}

export type WaitingKind = 'onAccount' | 'parked' | 'onlineWaiting' | 'otherOpen'

export function waitingKindOf(status: string): WaitingKind {
  if (status === 'ONACCOUNT') return 'onAccount'
  if (status === 'SAVED') return 'parked'
  if (status.startsWith('AWAITING')) return 'onlineWaiting'
  return 'otherOpen'
}

// ── open layaways (patches/0148) ─────────────────────────────────────────

/** An open Lightspeed layaway (LAYBY) moves to Sol Jewelry Suite as a live layaway. */
const OPEN_LAYAWAY = 'LAYBY'

export type CustomerLite = { id: string; first_name: string; last_name: string; legacy_ref: string | null }

/** The shop's default layaway terms (layaway_terms), or null when it has none. */
export type LayawayTermsLite = {
  schedule_kind: string
  first_payment_days: number
  term_days: number
  cancellation_fee_pct: number
}

/**
 * How the layaway's customer was found:
 *   linked     a customer an earlier import created for this Lightspeed customer
 *   matched    the one Sol Jewelry Suite customer with that exact name
 *   new        none: a customer is created from the Lightspeed name
 *   ambiguous  several Sol Jewelry Suite customers have that name: a new one is
 *              created (merge it on the customer page if it is one of them)
 */
export type CustomerMatch = 'linked' | 'matched' | 'new' | 'ambiguous'

/** One element of layaways_import_lightspeed()'s p_layaways. */
export type ImportLayaway = {
  legacy_ref: string
  sale_number: string
  created_at: string
  subtotal: number
  tax_amount: number
  tax_rate: number
  total: number
  notes: string
  customer: { id: string } | { legacy_ref: string; first_name: string; last_name: string; notes: string }
  items: ImportSaleItem[]
  payments: ImportSalePayment[]
  terms: {
    schedule_kind: string
    first_payment_due: string | null
    final_due_date: string | null
    cancellation_fee_pct: number
  }
}

export type LayawayPreview = {
  sale_number: string
  opened: string
  customer: string
  match: CustomerMatch
  total: number
  paid: number
  balance: number
  final_due: string | null
}

/** "carlos  Velázco" → "carlos velazco": how names are compared. */
export function nameKey(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
}

/** "carlos Velazco" → { first: 'Carlos', last: 'Velazco' }. */
export function splitName(full: string): { first: string; last: string } {
  const words = text(full).split(' ').filter(Boolean).map((w) => w[0]!.toUpperCase() + w.slice(1))
  if (words.length === 0) return { first: 'Lightspeed', last: 'Customer' }
  if (words.length === 1) return { first: words[0]!, last: '-' }
  return { first: words[0]!, last: words.slice(1).join(' ') }
}

function addDaysIso(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y!, m! - 1, d! + days)).toISOString().slice(0, 10)
}

// ── report ───────────────────────────────────────────────────────────────

export type SalesImportReport = {
  totalReceipts: number
  firstDate: string | null
  lastDate: string | null
  /** Sales that will be added. */
  toImport: number
  /** Of those: completed sales (refunds included), finished layaways, voided. */
  completed: number
  layaways: number
  refunds: number
  voided: number
  /** Sum of the totals of the completed sales that will be added. */
  toImportTotal: number
  toImportTax: number
  alreadyImported: number
  /** Imported before as completed, now voided in Lightspeed: voided here too. */
  toVoid: number
  /** Look like a sale also rung in Sol Jewelry Suite (left out when asked). */
  doubleRung: number
  /** Open Lightspeed layaways that move to Sol Jewelry Suite as live layaways. */
  layawaysToMove: number
  /** Of those, already paid in full: completed on import. */
  layawaysPaidUp: number
  /** What their customers still owe. */
  layawayBalance: number
  customersMatched: number
  customersNew: number
  customersAmbiguous: number
  /** Moved layaways that get Lightspeed's changes (patches/0149). */
  syncLayaways: number
  syncPayments: number
  syncAmount: number
  syncCompleted: number
  syncCancelled: number
  /** Moved layaways where something differs that the import does not change. */
  syncFlagged: number
  onAccount: number
  parked: number
  onlineWaiting: number
  otherOpen: number
  invalidRows: number
}

export type SalesImportSample = {
  sale_number: string
  date: string
  customer: string | null
  description: string
  status: 'completed' | 'voided'
  kind: 'retail' | 'layaway'
  total: number
  tenders: string
}

export type DoubleRing = {
  sale_number: string
  date: string
  total: number
  /** The Sol Jewelry Suite sale it matches. */
  match_sale_number: string
  match_id: string
}

export type NativeSale = { id: string; sale_number: string | null; total: number; created_at: string }

/** A moved layaway as it is in Sol Jewelry Suite now (for the sync, patches/0149). */
export type MovedLayawayState = {
  sale_number: string
  customer: string
  /** layaways.status */
  status: string
  total: number
  balance: number
  /** Its payments that came from Lightspeed. */
  lightspeedPayments: Array<{ occurred_at: string; amount: number; payment_method: string }>
  /** Payments taken in Sol Jewelry Suite on it (none while Lightspeed is the book). */
  solPawnPayments: number
}

/** One element of layaways_sync_lightspeed()'s p_sync. */
export type LayawaySync = { legacy_ref: string; cancel: boolean; payments: ImportSalePayment[] }

export type LayawaySyncFlag = 'total_differs' | 'payment_gone' | 'paid_in_sol_pawn' | 'closed_with_balance'

export type LayawaySyncPreview = {
  sale_number: string
  customer: string
  new_payments: number
  amount: number
  outcome: 'updated' | 'completed' | 'cancelled' | 'flag_only'
  flags: LayawaySyncFlag[]
}

/** Same payment = same moment, amount and method. */
export function paymentKey(p: { occurred_at: string; amount: number; payment_method: string }): string {
  return `${Date.parse(p.occurred_at)}|${p.amount.toFixed(2)}|${p.payment_method}`
}

/**
 * What a moved layaway needs from the file: the Lightspeed payments it does
 * not have yet (compared by moment, amount and method — never by position),
 * whether Lightspeed voided it, and what differs that an import must not
 * fix by itself.
 */
export function planLayawaySync(
  ref: string,
  status: string,
  fileTotal: number,
  filePayments: ImportSalePayment[],
  state: MovedLayawayState,
): { sync: LayawaySync | null; preview: LayawaySyncPreview | null } {
  const have = new Map<string, number>()
  for (const p of state.lightspeedPayments) {
    const k = paymentKey(p)
    have.set(k, (have.get(k) ?? 0) + 1)
  }
  const fresh: ImportSalePayment[] = []
  for (const p of filePayments) {
    const k = paymentKey(p)
    const n = have.get(k) ?? 0
    if (n > 0) { have.set(k, n - 1); continue }
    // Keyed by what it is, so a re-run finds it whatever its position.
    fresh.push({ ...p, legacy_ref: `${ref}:pay:${Date.parse(p.occurred_at)}:${p.payment_method}:${p.amount.toFixed(2)}` })
  }
  const flags: LayawaySyncFlag[] = []
  if (Math.abs(fileTotal - state.total) >= 0.005) flags.push('total_differs')
  if ([...have.values()].some((n) => n > 0)) flags.push('payment_gone')
  if (state.solPawnPayments > 0) flags.push('paid_in_sol_pawn')
  const added = r4(fresh.reduce((a, p) => a + p.amount, 0))
  const balanceAfter = r4(Math.max(0, state.balance - added))
  const cancel = status === 'VOIDED'
  if (status === 'LAYBY_CLOSED' && balanceAfter > 0) flags.push('closed_with_balance')

  if (state.status !== 'active') {
    return { sync: null, preview: null }
  }
  if (fresh.length === 0 && !cancel && flags.length === 0) return { sync: null, preview: null }
  const outcome: LayawaySyncPreview['outcome'] = cancel
    ? 'cancelled'
    : fresh.length > 0 && balanceAfter <= 0
      ? 'completed'
      : fresh.length > 0 ? 'updated' : 'flag_only'
  return {
    sync: fresh.length > 0 || cancel ? { legacy_ref: ref, cancel, payments: fresh } : null,
    preview: { sale_number: state.sale_number, customer: state.customer, new_payments: fresh.length, amount: added, outcome, flags },
  }
}

export type MapSalesOptions = {
  rows: Array<Record<string, string>>
  timezone: string
  /** legacy_ref → status of what was imported before. */
  existing: Map<string, string>
  /** Imported sales that are a Sol Jewelry Suite layaway now (moved): never voided by a re-run. */
  moved?: Set<string>
  /** The moved layaways still open, by legacy_ref: kept in step with the file. */
  movedState?: Map<string, MovedLayawayState>
  /** The shop's own sales (no legacy_ref), to spot a sale rung twice. */
  native: NativeSale[]
  /** Leave out receipts that look rung twice. */
  skipDoubleRung: boolean
  /** The shop's customers, to find each open layaway's customer. */
  customers?: CustomerLite[]
  /** The shop's default layaway terms. */
  terms?: LayawayTermsLite | null
  fileName?: string | null
}

export function mapLightspeedSales(opts: MapSalesOptions): {
  sales: ImportSale[]
  layaways: ImportLayaway[]
  toVoid: string[]
  report: SalesImportReport
  samples: SalesImportSample[]
  layawayPreview: LayawayPreview[]
  layawaySync: LayawaySync[]
  syncPreview: LayawaySyncPreview[]
  doubleRings: DoubleRing[]
} {
  const { receipts, invalidRows } = groupReceipts(opts.rows)
  const report: SalesImportReport = {
    totalReceipts: receipts.length, firstDate: null, lastDate: null,
    toImport: 0, completed: 0, layaways: 0, refunds: 0, voided: 0, toImportTotal: 0, toImportTax: 0,
    alreadyImported: 0, toVoid: 0, doubleRung: 0,
    layawaysToMove: 0, layawaysPaidUp: 0, layawayBalance: 0,
    customersMatched: 0, customersNew: 0, customersAmbiguous: 0,
    syncLayaways: 0, syncPayments: 0, syncAmount: 0, syncCompleted: 0, syncCancelled: 0, syncFlagged: 0,
    onAccount: 0, parked: 0, onlineWaiting: 0, otherOpen: 0,
    invalidRows,
  }
  const counterRegisters = new Set(receipts.filter((r) => !isOnlineRegister(r.register)).map((r) => r.register))
  const repeat = repeatSuffixes(receipts)
  const sales: ImportSale[] = []
  const layaways: ImportLayaway[] = []
  const toVoid: string[] = []
  const samples: SalesImportSample[] = []
  const layawayPreview: LayawayPreview[] = []
  const layawaySync: LayawaySync[] = []
  const syncPreview: LayawaySyncPreview[] = []
  const doubleRings: DoubleRing[] = []
  const moved = opts.moved ?? new Set<string>()

  // Customers by Lightspeed key and by name.
  const byLegacy = new Map<string, CustomerLite>()
  const byName = new Map<string, CustomerLite[]>()
  for (const c of opts.customers ?? []) {
    if (c.legacy_ref) byLegacy.set(c.legacy_ref, c)
    const k = nameKey(`${c.first_name} ${c.last_name}`)
    byName.set(k, [...(byName.get(k) ?? []), c])
  }
  const counted = new Set<string>()

  // Sol Jewelry Suite sales by time, each matched at most once.
  const native = opts.native
    .map((n) => ({ ...n, ms: Date.parse(n.created_at) }))
    .filter((n) => Number.isFinite(n.ms))
  const usedNative = new Set<string>()

  for (const r of receipts) {
    const day = r.date
    if (!report.firstDate || day < report.firstDate) report.firstDate = day
    if (!report.lastDate || day > report.lastDate) report.lastDate = day

    const openLayaway = r.status === OPEN_LAYAWAY
    if (!openLayaway && !IMPORTED_STATUSES.has(r.status)) { report[waitingKindOf(r.status)]++; continue }

    const online = isOnlineRegister(r.register)
    const ref = legacyRefOf(r)
    const before = opts.existing.get(ref)
    if (before != null) {
      report.alreadyImported++
      const state = opts.movedState?.get(ref)
      if (state && (openLayaway || r.status === 'LAYBY_CLOSED' || r.status === 'VOIDED')) {
        const plan = planLayawaySync(ref, r.status, r4(r.total), mapPayments(ref, r.payments, opts.timezone), state)
        if (plan.sync) layawaySync.push(plan.sync)
        if (plan.preview) {
          syncPreview.push(plan.preview)
          report.syncPayments += plan.preview.new_payments
          report.syncAmount = r4(report.syncAmount + plan.preview.amount)
          if (plan.preview.outcome === 'completed') report.syncCompleted++
          if (plan.preview.outcome === 'cancelled') report.syncCancelled++
          if (plan.preview.flags.length > 0) report.syncFlagged++
          if (plan.sync) report.syncLayaways++
        }
      }
      // Lightspeed voided a sale imported as completed: void it here too —
      // never one that is a Sol Jewelry Suite layaway now (it lives here).
      if (r.status === 'VOIDED' && before === 'completed' && !moved.has(ref)) { toVoid.push(ref); report.toVoid++ }
      continue
    }

    const createdAt = wallClockToUtc(r.date, r.time, opts.timezone)
    const voided = r.status === 'VOIDED'

    if (!voided && !openLayaway) {
      const ms = Date.parse(createdAt)
      const hit = native.find((n) =>
        !usedNative.has(n.id) &&
        Math.abs(n.total - r.total) < 0.005 &&
        Math.abs(n.ms - ms) <= DOUBLE_RING_MINUTES * 60_000)
      if (hit) {
        usedNative.add(hit.id)
        report.doubleRung++
        doubleRings.push({
          sale_number: r.receipt, date: `${r.date} ${r.time.slice(0, 5)}`, total: r.total,
          match_sale_number: hit.sale_number ?? '', match_id: hit.id,
        })
        if (opts.skipDoubleRung) continue
      }
    }

    const payments = mapPayments(ref, r.payments, opts.timezone)
    // The rate from the lines' own tax: the receipt's tax is rounded to the
    // cent (1.12 on 15.00 would read 7.47%, the lines say 1.125 = 7.5%).
    const lineTax = r.lines.length ? r.lines.reduce((x, l) => x + l.tax, 0) : r.tax
    const rate = r.subtotal !== 0 ? r4(lineTax / r.subtotal) : 0
    const taxRate = rate >= 0 && rate < 1 ? rate : 0
    const who = r.customerCode && r.customerCode.toUpperCase() !== 'WALKIN'
      ? (r.customerName || r.customerCode)
      : r.customerName
    const stamp = `Imported from Lightspeed (${r.register}, receipt ${r.receipt}${r.user ? `, rung by ${r.user}` : ''}${opts.fileName ? `, file ${opts.fileName}` : ''}).`
    const notes = clip(r.note ? `${stamp}\n${r.note}` : stamp, 2000)
    const base = online
      ? `W-${r.receipt}`
      : counterRegisters.size > 1 ? `${initials(r.register)}-${r.receipt}` : r.receipt
    const nth = repeat.get(r) ?? 1
    const saleNumber = nth > 1 ? `${base}-${nth}` : base
    const paid = r4(payments.reduce((s, p) => s + p.amount, 0))

    if (openLayaway) {
      // The customer: one an earlier run created, else the only one with
      // that name, else a new one.
      const custRef = `lightspeed:customer:${r.customerCode || nameKey(who || 'customer').replace(/ /g, '-')}`
      const linked = byLegacy.get(custRef)
      const same = byName.get(nameKey(who)) ?? []
      let match: CustomerMatch
      let customer: ImportLayaway['customer']
      let shown: string
      if (linked) {
        match = 'linked'; customer = { id: linked.id }; shown = `${linked.first_name} ${linked.last_name}`
      } else if (same.length === 1) {
        match = 'matched'; customer = { id: same[0]!.id }; shown = `${same[0]!.first_name} ${same[0]!.last_name}`
      } else {
        match = same.length > 1 ? 'ambiguous' : 'new'
        const { first, last } = splitName(who)
        customer = {
          legacy_ref: custRef, first_name: first, last_name: last,
          notes: clip(`From Lightspeed (customer ${r.customerCode || who}), with layaway receipt ${r.receipt}. Add the phone and ID.`, 500),
        }
        shown = `${first} ${last}`
      }
      // One count per customer, not per layaway.
      if (!counted.has(custRef)) {
        counted.add(custRef)
        if (match === 'matched' || match === 'linked') report.customersMatched++
        else if (match === 'ambiguous') report.customersAmbiguous++
        else report.customersNew++
      }

      const t = opts.terms ?? null
      const balance = r4(Math.max(0, Math.round(r.total * 100) / 100 - paid))
      const finalDue = t ? addDaysIso(r.date, t.term_days) : null
      layaways.push({
        legacy_ref: ref,
        sale_number: saleNumber,
        created_at: createdAt,
        subtotal: r4(r.subtotal),
        tax_amount: r4(r.tax),
        tax_rate: taxRate,
        total: r4(r.total),
        notes,
        customer,
        items: mapLines(r.lines),
        payments,
        terms: {
          schedule_kind: t?.schedule_kind ?? 'custom',
          first_payment_due: t ? addDaysIso(r.date, t.first_payment_days) : null,
          final_due_date: finalDue,
          cancellation_fee_pct: t?.cancellation_fee_pct ?? 0,
        },
      })
      report.layawaysToMove++
      if (balance <= 0) report.layawaysPaidUp++
      report.layawayBalance = r4(report.layawayBalance + balance)
      layawayPreview.push({
        sale_number: saleNumber, opened: r.date, customer: shown, match,
        total: r4(r.total), paid, balance, final_due: finalDue,
      })
      continue
    }

    const lastPaid = payments.reduce<string | null>((m, p) => (m == null || p.occurred_at > m ? p.occurred_at : m), null)
    const finishedLate = r.status === 'LAYBY_CLOSED' || r.status === 'ONACCOUNT_CLOSED'
    const closedAt = finishedLate && lastPaid && lastPaid > createdAt ? lastPaid : createdAt
    const kind: 'retail' | 'layaway' = r.status === 'LAYBY_CLOSED' ? 'layaway' : 'retail'

    const sale: ImportSale = {
      legacy_ref: ref,
      sale_number: saleNumber,
      sale_kind: kind,
      status: voided ? 'voided' : 'completed',
      channel: online ? 'online' : 'counter',
      subtotal: r4(r.subtotal),
      tax_amount: r4(r.tax),
      tax_rate: taxRate,
      total: r4(r.total),
      paid_total: paid,
      counterparty_name: clip(who, 200),
      notes,
      created_at: createdAt,
      completed_at: voided ? null : closedAt,
      voided_at: voided ? closedAt : null,
      void_reason: voided ? 'Voided in Lightspeed.' : null,
      items: mapLines(r.lines),
      payments,
    }
    sales.push(sale)

    report.toImport++
    if (voided) report.voided++
    else {
      report.completed++
      if (kind === 'layaway') report.layaways++
      if (r.total < 0) report.refunds++
      report.toImportTotal = r4(report.toImportTotal + sale.total)
      report.toImportTax = r4(report.toImportTax + sale.tax_amount)
    }
    if (samples.length < 12) {
      samples.push({
        sale_number: saleNumber,
        date: `${r.date} ${r.time.slice(0, 5)}`,
        customer: who || null,
        description: clip(r.lines.map((l) => l.details).filter(Boolean).join(' + ') || '—', 120),
        status: sale.status,
        kind,
        total: sale.total,
        tenders: [...new Set(r.payments.map((p) => p.tender))].join(', '),
      })
    }
  }

  return { sales, layaways, toVoid, report, samples, layawayPreview, layawaySync, syncPreview, doubleRings }
}
