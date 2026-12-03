/**
 * A shop's registers (patches/0189). Pure — no database import, so the
 * browser may take it.
 *
 * Each register takes a fixed set of CASH SOURCES; every source is on
 * exactly one active register of the shop. A register's money while its
 * session is open is the shop's money movements in that window
 * (loadDrawerTenders) keeping ONLY its sources' lines (maskTenders) — so two
 * drawers open at once never count the same money.
 */

import {
  DRAWER_TENDERS,
  drawerCashNet,
  type DrawerCashLines,
  type DrawerTender,
  type DrawerTenders,
} from './drawer-cash-lines'

/** Who sets up the shop's registers (Settings → Registers). */
export const REGISTER_SETUP_ROLES = ['owner', 'chain_admin', 'manager'] as const

export const CASH_SOURCES =['pos', 'repair', 'consignment', 'pawn', 'buys', 'vendor'] as const
export type CashSource = (typeof CASH_SOURCES)[number]

/** Which drawer lines each source is made of (drawer-cash.ts header). */
export const SOURCE_LINES: Record<CashSource, ReadonlyArray<keyof DrawerCashLines>> = {
  pos: ['posSales', 'posRefunds'],
  repair: ['repairPayments'],
  consignment: ['consignment'],
  pawn: ['pawnPayments', 'pawnLoans', 'pawnLoanVoids'],
  buys: ['buys'],
  vendor: ['vendorPayments'],
}

export function isCashSource(v: unknown): v is CashSource {
  return typeof v === 'string' && (CASH_SOURCES as ReadonlyArray<string>).includes(v)
}

/** The lines of these sources; every other line 0. */
export function maskLines(lines: DrawerCashLines, sources: ReadonlyArray<CashSource>): DrawerCashLines {
  const keep = new Set(sources.flatMap((s) => SOURCE_LINES[s]))
  const out = { ...lines }
  for (const k of Object.keys(out) as Array<keyof DrawerCashLines>) if (!keep.has(k)) out[k] = 0
  return out
}

export function maskTenders(t: DrawerTenders, sources: ReadonlyArray<CashSource>): DrawerTenders {
  return Object.fromEntries(DRAWER_TENDERS.map((k) => [k, maskLines(t[k], sources)])) as DrawerTenders
}

export type RegisterDraft = {
  id: string | null
  name: string
  cash_sources: CashSource[]
  is_active: boolean
}

export type RegisterSetupError =
  | { kind: 'name'; index: number }
  | { kind: 'duplicate_name'; index: number }
  | { kind: 'source_twice'; source: CashSource }
  | { kind: 'source_missing'; source: CashSource }
  | { kind: 'none_active' }

/**
 * The same rules registers_save() enforces, checked first for a clear
 * message: a name (1-40), names not repeated, every source on exactly one
 * active register, at least one active register.
 */
export function checkRegisterSetup(rows: ReadonlyArray<RegisterDraft>): RegisterSetupError | null {
  const seen = new Set<string>()
  for (let i = 0; i < rows.length; i++) {
    const name = rows[i].name.trim()
    if (name.length < 1 || name.length > 40) return { kind: 'name', index: i }
    if (seen.has(name.toLowerCase())) return { kind: 'duplicate_name', index: i }
    seen.add(name.toLowerCase())
  }
  const active = rows.filter((r) => r.is_active)
  if (active.length === 0) return { kind: 'none_active' }
  for (const s of CASH_SOURCES) {
    const n = active.filter((r) => r.cash_sources.includes(s)).length
    if (n > 1) return { kind: 'source_twice', source: s }
    if (n === 0) return { kind: 'source_missing', source: s }
  }
  return null
}

// ── The close ────────────────────────────────────────────────────────────────

const r4 = (x: number): number => Math.round(x * 10000) / 10000

/** US bills and coins, smallest first — the "count by denomination" list. */
export const DENOMINATIONS = ['0.01', '0.05', '0.10', '0.25', '1', '2', '5', '10', '20', '50', '100'] as const
export type Denomination = (typeof DENOMINATIONS)[number]

/** The cash a denomination count adds up to, in whole cents (no float drift). */
export function denominationTotal(counts: Partial<Record<Denomination, number>>): number {
  let cents = 0
  for (const d of DENOMINATIONS) {
    const q = Math.max(0, Math.floor(counts[d] ?? 0))
    cents += q * Math.round(Number(d) * 100)
  }
  return cents / 100
}

/** What each payment type should hold: cash = opening + net, others = net. */
export function expectedByTender(openingCash: number, t: DrawerTenders): Record<DrawerTender, number> {
  return Object.fromEntries(
    DRAWER_TENDERS.map((k) => [k, r4((k === 'cash' ? openingCash : 0) + drawerCashNet(t[k]))]),
  ) as Record<DrawerTender, number>
}

/** Over / short / balanced, from counted − expected. */
export function varianceKind(variance: number): 'over' | 'short' | 'balanced' {
  if (Math.abs(variance) < 0.005) return 'balanced'
  return variance > 0 ? 'over' : 'short'
}

/** Cash going to the bank: what was counted less what stays for tomorrow. */
export function cashToBank(counted: number, closingFloat: number): number {
  return r4(Math.max(0, counted - Math.max(0, closingFloat)))
}
