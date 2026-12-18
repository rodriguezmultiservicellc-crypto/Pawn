/**
 * Memo report (patches/0325; Eddy, 2026-12-19: "is there a memo report?").
 * Three parts, all from what the database recorded — never recomputed:
 *
 *   1. On memo NOW, per vendor (open inventory_memos; as of the shop's today).
 *   2. ACTIVITY in the date range (shop's days): a memo started (marked, or
 *      back on memo when its sale was undone) or ended (sold, bought,
 *      returned, not memo). A sold piece shows what it sold for (its sale
 *      line: unit price × quantity − line discount) against its memo cost.
 *   3. OWED on memo bills (kind 'memo_bill', not voided, balance left), as of
 *      today.
 *
 * inventory_memos / inventory_receipts have RLS on with NO policy: the
 * loader takes the ADMIN client and is called only after the caller holds
 * 'inventory.memo', with the tenant ids of the caller's report scope.
 * The pure helpers below are what the page, CSV and PDF all use.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { allRows, chunks } from './all-rows'
import { reportBounds, reportToday } from './range'
import { memoDueState } from '@/lib/inventory/memo'
import { GRAMS_PER_TROY_OZ, goldFraction } from '@/lib/spot-prices/purity'
import { todayInTimezone } from '@/lib/jurisdictions/rules'
import type { ReportRange } from './types'

export type MemoActivityKind = 'marked' | 'back_on_memo' | 'sold' | 'bought' | 'returned' | 'cancelled'

export type MemoActivityRow = {
  memo_id: string
  /** When it happened (ISO). */
  at: string
  kind: MemoActivityKind
  item_id: string
  sku: string | null
  description: string | null
  vendor_id: string
  vendor: string
  cost: number
  /** What the piece sold for (sold only). */
  sale_price: number | null
  /** sale_price − cost (sold only). */
  margin: number | null
  sale_id: string | null
  bill_id: string | null
  bill_number: string | null
  /** A sale undone later: its bill was voided and the piece went back on memo. Not counted. */
  undone: boolean
  /** The shop's day it happened (the sale day for a sold piece). */
  day: string
  weight_grams: number | null
  /** '14K', '925'… as the piece has it. */
  purity: string | null
  /** Sold / bought only: 24k gold spot (USD per troy oz) at that moment — the newest price no more than 3 days older (like inventory_spot_at). */
  gold_oz: number | null
  /** Sold / bought gold pieces: weight × gold content × gold_oz / grams per oz. */
  gold_value: number | null
}

export type MemoNowByVendor = {
  vendor_id: string
  vendor: string
  pieces: number
  cost: number
  past_due: number
  due_soon: number
}

export type MemoVendorActivity = {
  vendor_id: string
  vendor: string
  marked: number
  sold: number
  /** Memo cost of what sold + what the store bought = what the vendor is owed for the range. */
  owed_cost: number
  sales: number
  margin: number
  bought: number
  returned: number
  /** Gold value on the sale day of what sold or was bought (gold pieces with a weight and karat only). */
  gold_value: number
}

export type MemoOwedBill = {
  bill_id: string
  bill_number: string
  vendor_id: string
  vendor: string
  sale_day: string
  due_on: string
  total: number
  paid: number
  balance: number
  overdue: boolean
}

export type MemoReport = {
  now: MemoNowByVendor[]
  activity: MemoActivityRow[]
  byVendor: MemoVendorActivity[]
  owed: MemoOwedBill[]
  totals: {
    now_pieces: number
    now_cost: number
    past_due: number
    sold: number
    sales: number
    margin: number
    owed: number
    overdue: number
  }
}

const cents = (n: number) => Math.round(n * 100)
const dollars = (c: number) => c / 100

/** Open memos per vendor, by vendor name. Pure. */
export function memoNowByVendor(
  open: ReadonlyArray<{ vendor_id: string; vendor: string; cost: number; return_by: string | null }>,
  today: string,
): MemoNowByVendor[] {
  const by = new Map<string, MemoNowByVendor & { c: number }>()
  for (const m of open) {
    const v = by.get(m.vendor_id) ?? { vendor_id: m.vendor_id, vendor: m.vendor, pieces: 0, cost: 0, past_due: 0, due_soon: 0, c: 0 }
    v.pieces += 1
    v.c += cents(m.cost)
    const s = memoDueState(m.return_by, today)
    if (s === 'overdue') v.past_due += 1
    else if (s === 'soon') v.due_soon += 1
    by.set(m.vendor_id, v)
  }
  return [...by.values()]
    .map(({ c, ...v }) => ({ ...v, cost: dollars(c) }))
    .sort((a, b) => a.vendor.localeCompare(b.vendor))
}

/** The range's activity per vendor, by vendor name. Pure. */
export function memoActivityByVendor(rows: ReadonlyArray<MemoActivityRow>): MemoVendorActivity[] {
  const by = new Map<string, { v: MemoVendorActivity; owed: number; sales: number; margin: number; gold: number }>()
  for (const r of rows) {
    const e =
      by.get(r.vendor_id) ??
      {
        v: { vendor_id: r.vendor_id, vendor: r.vendor, marked: 0, sold: 0, owed_cost: 0, sales: 0, margin: 0, bought: 0, returned: 0, gold_value: 0 },
        owed: 0,
        sales: 0,
        margin: 0,
        gold: 0,
      }
    if (r.undone) {
      by.set(r.vendor_id, e)
      continue
    }
    if (r.kind === 'marked') e.v.marked += 1
    else if (r.kind === 'returned') e.v.returned += 1
    else if (r.kind === 'bought') {
      e.v.bought += 1
      e.owed += cents(r.cost)
      e.gold += cents(r.gold_value ?? 0)
    } else if (r.kind === 'sold') {
      e.v.sold += 1
      e.owed += cents(r.cost)
      e.sales += cents(r.sale_price ?? 0)
      e.margin += cents(r.margin ?? 0)
      e.gold += cents(r.gold_value ?? 0)
    }
    by.set(r.vendor_id, e)
  }
  return [...by.values()]
    .map((e) => ({ ...e.v, owed_cost: dollars(e.owed), sales: dollars(e.sales), margin: dollars(e.margin), gold_value: dollars(e.gold) }))
    .sort((a, b) => a.vendor.localeCompare(b.vendor))
}

/** What a sale line brought in: unit price × quantity − line discount, in cents. Pure. */
export function saleLineCents(line: { unit_price: number; quantity: number; line_discount: number }): number {
  return cents(line.unit_price) * line.quantity - cents(line.line_discount)
}

/** The newest spot at or before `at`, no more than 3 days older (mirrors inventory_spot_at). `rows` sorted by time, oldest first. Pure. */
export function spotAt(rows: ReadonlyArray<{ at: string; oz: number }>, at: string): number | null {
  const t = Date.parse(at)
  let found: number | null = null
  for (const r of rows) {
    const rt = Date.parse(r.at)
    if (rt > t) break
    if (rt > t - 3 * 24 * 3600 * 1000 && r.oz > 0) found = r.oz
  }
  return found
}

/** A piece's pure gold value at a spot: weight × gold content × spot per gram, in whole cents. Pure. */
export function goldValueAt(weightGrams: number | null, fraction: number | null, oz: number | null): number | null {
  if (weightGrams == null || !(weightGrams > 0) || fraction == null || oz == null) return null
  return Math.round(weightGrams * fraction * (oz / GRAMS_PER_TROY_OZ) * 100) / 100
}

type Admin = SupabaseClient<Database>

type MemoRaw = {
  id: string
  item_id: string
  vendor_id: string
  cost: number | string
  return_by: string | null
  started_at: string
  started_how: string
  ended_at: string | null
  end_kind: string | null
  sale_id: string | null
  bill_id: string | null
  item: { sku: string | null; description: string | null; metal: string | null; karat: string | null; weight_grams: number | string | null; coating: string | null } | null
  vendor: { name: string } | null
  bill: { receipt_number: string; voided_at: string | null } | null
}

const MEMO_COLS =
  'id, item_id, vendor_id, cost, return_by, started_at, started_how, ended_at, end_kind, sale_id, bill_id, item:inventory_items!inventory_memos_item_id_fkey(sku, description, metal, karat, weight_grams, coating), vendor:vendors(name), bill:inventory_receipts!inventory_memos_bill_id_fkey(receipt_number, voided_at)'

export async function getMemoReport(args: {
  admin: Admin
  tenantIds: ReadonlyArray<string>
  range: ReportRange
}): Promise<MemoReport> {
  const { admin, range } = args
  const tenantIds = [...args.tenantIds]
  const { fromIso, toExclusiveIso } = reportBounds(range)
  const today = reportToday(range)

  const [open, started, ended, bills] = await Promise.all([
    allRows<MemoRaw>('memo_report_open', (from, to) =>
      admin.from('inventory_memos').select(MEMO_COLS).in('tenant_id', tenantIds).is('ended_at', null).order('id').range(from, to),
    ),
    allRows<MemoRaw>('memo_report_started', (from, to) =>
      admin
        .from('inventory_memos')
        .select(MEMO_COLS)
        .in('tenant_id', tenantIds)
        .gte('started_at', fromIso)
        .lt('started_at', toExclusiveIso)
        .order('id')
        .range(from, to),
    ),
    allRows<MemoRaw>('memo_report_ended', (from, to) =>
      admin
        .from('inventory_memos')
        .select(MEMO_COLS)
        .in('tenant_id', tenantIds)
        .gte('ended_at', fromIso)
        .lt('ended_at', toExclusiveIso)
        .order('id')
        .range(from, to),
    ),
    allRows<{
      id: string
      receipt_number: string
      vendor_id: string
      received_on: string
      due_on: string
      total_cost: number | string
      paid_total: number | string
      vendor: { name: string } | null
    }>('memo_report_bills', (from, to) =>
      admin
        .from('inventory_receipts')
        .select('id, receipt_number, vendor_id, received_on, due_on, total_cost, paid_total, vendor:vendors(name)')
        .in('tenant_id', tenantIds)
        .eq('kind', 'memo_bill')
        .is('voided_at', null)
        .is('deleted_at', null)
        .order('due_on')
        .order('id')
        .range(from, to),
    ),
  ])

  // What each sold piece sold for: its line on the sale.
  const sold = ended.filter((m) => m.end_kind === 'sold' && m.sale_id)
  const linePrice = new Map<string, number>()
  for (const part of chunks([...new Set(sold.map((m) => m.sale_id as string))])) {
    const { data, error } = await admin
      .from('sale_items')
      .select('sale_id, inventory_item_id, unit_price, quantity, line_discount')
      .in('tenant_id', tenantIds)
      .in('sale_id', part)
      .is('deleted_at', null)
    if (error) throw new Error(`memo report sale lines: ${error.message}`)
    for (const l of data ?? []) {
      if (!l.inventory_item_id) continue
      const key = `${l.sale_id}:${l.inventory_item_id}`
      linePrice.set(
        key,
        (linePrice.get(key) ?? 0) +
          saleLineCents({ unit_price: Number(l.unit_price), quantity: Number(l.quantity), line_discount: Number(l.line_discount) }),
      )
    }
  }

  // 24k gold spot around every sale / purchase in the range (paged), for the gold value that day.
  const buys = ended.filter((m) => (m.end_kind === 'sold' || m.end_kind === 'bought') && m.ended_at)
  let spots: Array<{ at: string; oz: number }> = []
  if (buys.length > 0) {
    const times = buys.map((m) => m.ended_at as string).sort()
    const lo = new Date(Date.parse(times[0]) - 3 * 24 * 3600 * 1000).toISOString()
    const rows = await allRows<{ fetched_at: string; price_per_troy_oz: number | string }>('memo_report_spot', (from, to) =>
      admin
        .from('spot_prices')
        .select('fetched_at, price_per_troy_oz')
        .eq('metal_type', 'gold')
        .eq('purity', 'pure_24k')
        .gte('fetched_at', lo)
        .lte('fetched_at', times[times.length - 1])
        .order('fetched_at')
        .order('id')
        .range(from, to),
    )
    spots = rows.map((r) => ({ at: r.fetched_at, oz: Number(r.price_per_troy_oz) }))
  }

  const base = (m: MemoRaw, at: string) => {
    const weight = m.item?.weight_grams == null ? null : Number(m.item.weight_grams)
    const sale = m.end_kind === 'sold' || m.end_kind === 'bought'
    const oz = sale && at === m.ended_at ? spotAt(spots, at) : null
    return {
      memo_id: m.id,
      item_id: m.item_id,
      sku: m.item?.sku ?? null,
      description: m.item?.description ?? null,
      vendor_id: m.vendor_id,
      vendor: m.vendor?.name ?? '—',
      cost: Number(m.cost),
      day: todayInTimezone(range.timezone, new Date(at)),
      weight_grams: weight,
      purity: m.item?.karat ?? null,
      gold_oz: oz,
      gold_value: oz == null ? null : goldValueAt(weight, goldFraction(m.item?.metal, m.item?.karat, m.item?.coating), oz),
    }
  }
  const activity: MemoActivityRow[] = [
    ...started.map((m) => ({
      ...base(m, m.started_at),
      at: m.started_at,
      kind: (m.started_how === 'sale_undone' ? 'back_on_memo' : 'marked') as MemoActivityKind,
      sale_price: null,
      margin: null,
      sale_id: null,
      bill_id: null,
      bill_number: null,
      undone: false,
    })),
    ...ended.map((m) => {
      const kind = (m.end_kind ?? 'cancelled') as MemoActivityKind
      const priceC = kind === 'sold' && m.sale_id ? linePrice.get(`${m.sale_id}:${m.item_id}`) : undefined
      return {
        ...base(m, m.ended_at as string),
        at: m.ended_at as string,
        kind,
        sale_price: priceC == null ? null : dollars(priceC),
        margin: priceC == null ? null : dollars(priceC - cents(Number(m.cost))),
        sale_id: m.sale_id,
        bill_id: m.bill_id,
        bill_number: m.bill?.receipt_number ?? null,
        undone: !!m.bill?.voided_at,
      }
    }),
  ].sort((a, b) => (a.at === b.at ? a.memo_id.localeCompare(b.memo_id) : a.at < b.at ? 1 : -1))

  const now = memoNowByVendor(
    open.map((m) => ({ vendor_id: m.vendor_id, vendor: m.vendor?.name ?? '—', cost: Number(m.cost), return_by: m.return_by })),
    today,
  )
  const owed: MemoOwedBill[] = bills
    .map((b) => {
      const balanceC = cents(Number(b.total_cost)) - cents(Number(b.paid_total))
      return {
        bill_id: b.id,
        bill_number: b.receipt_number,
        vendor_id: b.vendor_id,
        vendor: b.vendor?.name ?? '—',
        sale_day: b.received_on,
        due_on: b.due_on,
        total: Number(b.total_cost),
        paid: Number(b.paid_total),
        balance: dollars(Math.max(0, balanceC)),
        overdue: balanceC > 0 && b.due_on < today,
      }
    })
    .filter((b) => b.balance > 0)

  const byVendor = memoActivityByVendor(activity)
  const sum = (xs: number[]) => dollars(xs.reduce((a, x) => a + cents(x), 0))
  return {
    now,
    activity,
    byVendor,
    owed,
    totals: {
      now_pieces: now.reduce((a, v) => a + v.pieces, 0),
      now_cost: sum(now.map((v) => v.cost)),
      past_due: now.reduce((a, v) => a + v.past_due, 0),
      sold: byVendor.reduce((a, v) => a + v.sold, 0),
      sales: sum(byVendor.map((v) => v.sales)),
      margin: sum(byVendor.map((v) => v.margin)),
      owed: sum(owed.map((b) => b.balance)),
      overdue: sum(owed.filter((b) => b.overdue).map((b) => b.balance)),
    },
  }
}
