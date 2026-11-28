import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requireRoleInTenant } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { loadTechnicianOptions } from '@/lib/repair/technicians'
import { loadHoldings, loadMaterials } from '@/lib/repair/bench-materials-server'
import type { TenantRole } from '@/types/database-aliases'
import BenchStockContent, { type BenchEventView } from './content'

const LEAD_ROLES: TenantRole[] = ['owner', 'manager', 'chain_admin']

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
    .select('has_repair')
    .eq('id', tenantId)
    .maybeSingle()
  if (!tenant?.has_repair) redirect('/dashboard')

  const admin = createAdminClient()
  const [materials, holdings, technicians, { data: events }] = await Promise.all([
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
  ])

  const names = new Map(technicians.map((t) => [t.id, t.label]))
  const matNames = new Map(materials.map((m) => [m.id, m.name]))
  const history: BenchEventView[] = (events ?? []).map((e) => ({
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

  return (
    <BenchStockContent
      materials={materials}
      holdings={holdings.map((h) => ({ ...h, technician_name: names.get(h.technician_id) ?? '' }))}
      technicians={technicians}
      history={history}
    />
  )
}
