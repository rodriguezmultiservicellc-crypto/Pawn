import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requireRoleInTenant } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { loadTechnicianOptions } from '@/lib/repair/technicians'
import { loadHoldings, loadMaterials } from '@/lib/repair/bench-materials-server'
import { writeOffTotals } from '@/lib/repair/bench-materials'
import { allRows } from '@/lib/reports/all-rows'
import { todayInTimezone } from '@/lib/jurisdictions/rules'
import type { TenantRole } from '@/types/database-aliases'
import BenchStockContent, { type BenchEventView, type UnaccountedView } from './content'

const LEAD_ROLES: TenantRole[] = ['owner', 'manager', 'chain_admin']
const DISCREPANCY_COLS =
  'id, material_id, technician_id, grams, total_cost, status, notes, opened_at, resolved_at, resolution_notes'

/**
 * /repair/bench-stock — the materials the shop gives its technicians (wire,
 * solder, gold stock…): what each one holds, by weight and average cost, and
 * every issue / use / take back / count (patches/0136).
 */
export default async function BenchStockPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (!ctx.tenantRole || !LEAD_ROLES.includes(ctx.tenantRole)) redirect('/repair')
  const tenantId = ctx.tenantId
  await requireRoleInTenant(tenantId, LEAD_ROLES)

  const { data: tenant } = await ctx.supabase
    .from('tenants')
    .select('has_repair, timezone')
    .eq('id', tenantId)
    .maybeSingle()
  if (!tenant?.has_repair) redirect('/dashboard')

  const admin = createAdminClient()
  const [materials, holdings, technicians, { data: events }, { data: open }, { data: settled }] = await Promise.all([
    loadMaterials(admin, tenantId),
    loadHoldings(admin, tenantId),
    loadTechnicianOptions(ctx.supabase, tenantId),
    admin
      .from('repair_material_events')
      .select(
        'id, kind, grams_delta, cost_per_gram, cost_delta, balance_after, notes, created_at, material_id, technician_id, performed_by, ticket_id, ticket:repair_tickets(ticket_number)',
      )
      .eq('tenant_id', tenantId)
      .order('created_at', { ascending: false })
      .limit(100),
    // Shortfalls being looked into (patches/0138): every open one, and the
    // last ones settled so the outcome stays in view.
    admin
      .from('repair_material_discrepancies')
      .select(DISCREPANCY_COLS)
      .eq('tenant_id', tenantId)
      .eq('status', 'open')
      .order('opened_at', { ascending: false }),
    admin
      .from('repair_material_discrepancies')
      .select(DISCREPANCY_COLS)
      .eq('tenant_id', tenantId)
      .neq('status', 'open')
      .order('resolved_at', { ascending: false })
      .limit(100),
  ])

  // Every write-off, for the totals (paged: a plain select stops at 1,000).
  const [countLosses, writtenOff] = await Promise.all([
    allRows<{ id: string; cost_delta: number; created_at: string }>('bench_count_losses', (from, to) =>
      admin
        .from('repair_material_events')
        .select('id, cost_delta, created_at')
        .eq('tenant_id', tenantId)
        .eq('kind', 'count')
        .lt('grams_delta', 0)
        .order('created_at')
        .order('id')
        .range(from, to),
    ),
    allRows<{ id: string; total_cost: number; resolved_at: string }>('bench_written_off', (from, to) =>
      admin
        .from('repair_material_discrepancies')
        .select('id, total_cost, resolved_at')
        .eq('tenant_id', tenantId)
        .eq('status', 'written_off')
        .order('resolved_at')
        .order('id')
        .range(from, to),
    ),
  ])
  const tz = tenant.timezone
  const writeOffs = writeOffTotals({
    countLosses: countLosses.map((c) => ({ cost_delta: Number(c.cost_delta), at: c.created_at })),
    writtenOff: writtenOff.map((w) => ({ total_cost: Number(w.total_cost), at: w.resolved_at })),
    month: todayInTimezone(tz).slice(0, 7),
    dayOf: (at) => todayInTimezone(tz, new Date(at)),
  })

  const names = new Map(technicians.map((t) => [t.id, t.label]))
  const matNames = new Map(materials.map((m) => [m.id, m.name]))
  const ledger: BenchEventView[] = (events ?? []).map((e) => ({
    id: e.id,
    kind: e.kind as BenchEventView['kind'],
    material: matNames.get(e.material_id) ?? '',
    technician: names.get(e.technician_id) ?? '',
    by: e.performed_by ? (names.get(e.performed_by) ?? '') : '',
    grams_delta: Number(e.grams_delta),
    cost_per_gram: Number(e.cost_per_gram),
    cost_delta: Number(e.cost_delta),
    balance_after: Number(e.balance_after),
    ticket_id: e.ticket_id,
    ticket_number: e.ticket?.ticket_number ?? null,
    notes: e.notes,
    created_at: e.created_at,
  }))
  // A shortfall settled with no grams moving (written off / found in the
  // shop) has no ledger row: it joins the history from its resolution.
  const resolutions: BenchEventView[] = (settled ?? [])
    .filter((d) => d.status === 'written_off' || d.status === 'found_shop')
    .map((d) => ({
      id: `res-${d.id}`,
      kind: d.status as 'written_off' | 'found_shop',
      material: matNames.get(d.material_id) ?? '',
      technician: names.get(d.technician_id) ?? '',
      by: '',
      grams_delta: d.status === 'written_off' ? -Number(d.grams) : 0,
      cost_per_gram: 0,
      cost_delta: d.status === 'written_off' ? -Number(d.total_cost) : 0,
      balance_after: null,
      ticket_id: null,
      ticket_number: null,
      notes: d.resolution_notes,
      created_at: d.resolved_at ?? d.opened_at,
    }))
  const history = [...ledger, ...resolutions]
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, 100)

  // Every open shortfall, then the last 10 settled.
  const unaccounted: UnaccountedView[] = [...(open ?? []), ...(settled ?? []).slice(0, 10)].map((d) => ({
    id: d.id,
    material: matNames.get(d.material_id) ?? '',
    technician: names.get(d.technician_id) ?? '',
    grams: Number(d.grams),
    total_cost: Number(d.total_cost),
    status: d.status as UnaccountedView['status'],
    notes: d.notes,
    opened_at: d.opened_at,
    resolved_at: d.resolved_at,
    resolution_notes: d.resolution_notes,
  }))

  return (
    <BenchStockContent
      unaccounted={unaccounted}
      writeOffs={writeOffs}
      materials={materials}
      holdings={holdings.map((h) => ({ ...h, technician_name: names.get(h.technician_id) ?? '' }))}
      technicians={technicians}
      history={history}
    />
  )
}
