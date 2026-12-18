import 'server-only'

/**
 * Commissions reads (patches/0329). commission_rates / _settings / _entries
 * have RLS on with NO policy: read with the service role ONLY after the
 * caller holds the key (team.commissions_rules for the rates;
 * team.commissions_view — and _all for someone else's — for the report),
 * always filtered by tenant_id (rule 8). Whose rows are read is decided by
 * `commissionsWho` BEFORE these run.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { allRows, chunks } from '@/lib/reports/all-rows'
import { reportBounds } from '@/lib/reports/range'
import type { ReportRange } from '@/lib/reports/types'
import { commissionTotals, type CommissionTotal } from './commissions'

export type StaffPerson = { id: string; name: string }

/** The store's active staff (not portal customers, not a phone locked to quick intake), by name. */
export async function loadCommissionStaff(tenantId: string): Promise<StaffPerson[]> {
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('user_tenants')
    .select('user_id, role, quick_intake_only')
    .eq('tenant_id', tenantId)
    .eq('is_active', true)
  if (error) throw new Error(`commission staff: not read (${error.message})`)
  const ids = (data ?? []).filter((m) => m.role !== 'client' && !m.quick_intake_only).map((m) => m.user_id)
  const names = await namesById(ids)
  return ids.map((id) => ({ id, name: names.get(id) ?? '—' })).sort((a, b) => a.name.localeCompare(b.name))
}

async function namesById(ids: ReadonlyArray<string>): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  for (const part of chunks([...new Set(ids)], 100)) {
    const { data } = await createAdminClient().from('profiles').select('id, full_name, username, email').in('id', part)
    for (const p of data ?? []) out.set(p.id, p.full_name || p.username || p.email || '—')
  }
  return out
}

export type CommissionRules = {
  staff: StaffPerson[]
  people: Record<string, number>
  categories: Record<string, number>
  onlineUserId: string | null
}

export async function loadCommissionRules(tenantId: string): Promise<CommissionRules> {
  const admin = createAdminClient()
  const [staff, rates, settings] = await Promise.all([
    loadCommissionStaff(tenantId),
    admin.from('commission_rates').select('user_id, category, pct').eq('tenant_id', tenantId),
    admin.from('commission_settings').select('online_user_id').eq('tenant_id', tenantId).maybeSingle(),
  ])
  if (rates.error) throw new Error(`commission rates: not read (${rates.error.message})`)
  if (settings.error) throw new Error(`commission settings: not read (${settings.error.message})`)
  const people: Record<string, number> = {}
  const categories: Record<string, number> = {}
  for (const r of rates.data ?? []) {
    if (r.user_id) people[r.user_id] = Number(r.pct)
    else if (r.category) categories[r.category] = Number(r.pct)
  }
  return { staff, people, categories, onlineUserId: settings.data?.online_user_id ?? null }
}

export type CommissionLine = {
  id: string
  created_at: string
  user_id: string
  user_name: string
  source: 'sale' | 'repair'
  reason: string
  category: string | null
  basis: number
  rate: number
  amount: number
  sale_id: string | null
  sale_number: string | null
  repair_ticket_id: string | null
  ticket_number: string | null
  description: string | null
}

export type CommissionReport = {
  lines: CommissionLine[]
  totals: Array<CommissionTotal & { name: string }>
  net: number
  staff: StaffPerson[]
}

/** Every commission entry in the shop's dates (paged), for one person or everyone. */
export async function loadCommissionReport(args: {
  tenantIds: ReadonlyArray<string>
  range: ReportRange
  who: 'all' | string
}): Promise<CommissionReport> {
  const admin = createAdminClient()
  const { fromIso, toExclusiveIso } = reportBounds(args.range)
  type Raw = {
    id: string
    created_at: string
    user_id: string
    source: string
    reason: string
    category: string | null
    basis: number | string
    rate: number | string
    amount: number | string
    sale_id: string | null
    sale_item_id: string | null
    repair_ticket_id: string | null
  }
  const rows = await allRows<Raw>('commission_report', (lo, hi) => {
    let q = admin
      .from('commission_entries')
      .select('id, created_at, user_id, source, reason, category, basis, rate, amount, sale_id, sale_item_id, repair_ticket_id')
      .in('tenant_id', [...args.tenantIds])
      .gte('created_at', fromIso)
      .lt('created_at', toExclusiveIso)
    if (args.who !== 'all') q = q.eq('user_id', args.who)
    return q.order('created_at', { ascending: false }).order('id').range(lo, hi)
  })

  const saleNumbers = new Map<string, string | null>()
  const itemText = new Map<string, string>()
  const tickets = new Map<string, string | null>()
  for (const part of chunks([...new Set(rows.map((r) => r.sale_id).filter((x): x is string => !!x))], 100)) {
    const { data, error } = await admin.from('sales').select('id, sale_number').in('id', part)
    if (error) throw new Error(`commission sales: not read (${error.message})`)
    for (const s of data ?? []) saleNumbers.set(s.id, s.sale_number)
  }
  for (const part of chunks([...new Set(rows.map((r) => r.sale_item_id).filter((x): x is string => !!x))], 100)) {
    const { data, error } = await admin.from('sale_items').select('id, description').in('id', part)
    if (error) throw new Error(`commission lines: not read (${error.message})`)
    for (const s of data ?? []) itemText.set(s.id, s.description)
  }
  for (const part of chunks([...new Set(rows.map((r) => r.repair_ticket_id).filter((x): x is string => !!x))], 100)) {
    const { data, error } = await admin.from('repair_tickets').select('id, ticket_number').in('id', part)
    if (error) throw new Error(`commission repairs: not read (${error.message})`)
    for (const t of data ?? []) tickets.set(t.id, t.ticket_number)
  }
  const names = await namesById(rows.map((r) => r.user_id))
  const lines: CommissionLine[] = rows.map((r) => ({
    id: r.id,
    created_at: r.created_at,
    user_id: r.user_id,
    user_name: names.get(r.user_id) ?? '—',
    source: r.source === 'repair' ? 'repair' : 'sale',
    reason: r.reason,
    category: r.category,
    basis: Number(r.basis),
    rate: Number(r.rate),
    amount: Number(r.amount),
    sale_id: r.sale_id,
    sale_number: r.sale_id ? saleNumbers.get(r.sale_id) ?? null : null,
    repair_ticket_id: r.repair_ticket_id,
    ticket_number: r.repair_ticket_id ? tickets.get(r.repair_ticket_id) ?? null : null,
    description: r.sale_item_id ? itemText.get(r.sale_item_id) ?? null : null,
  }))
  const totals = commissionTotals(lines).map((t) => ({ ...t, name: names.get(t.user_id) ?? '—' }))
  const net = Math.round(totals.reduce((s, t) => s + Math.round(t.net * 100), 0)) / 100
  const staff = args.tenantIds.length === 1 ? await loadCommissionStaff(args.tenantIds[0]) : []
  return { lines, totals, net, staff }
}
