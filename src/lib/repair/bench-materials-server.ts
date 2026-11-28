/**
 * Bench materials (patches/0136) — server side. The four tables have RLS on
 * with NO policy: read and written only with the service-role client, AFTER
 * the caller's role was checked (rule 10). Every write is one of the
 * repair_material_* functions; nothing here writes a balance or a use.
 */

import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { profileLabel } from './technicians'
import { materialErrorToken, type MaterialError } from './bench-materials'

type Admin = ReturnType<typeof createAdminClient>

export type BenchMaterial = {
  id: string
  name: string
  last_cost_per_gram: number | null
  is_active: boolean
}

/** One material on a technician's bench. */
export type BenchHolding = {
  material_id: string
  name: string
  grams: number
  avg_cost_per_gram: number
  /** The job it is marked on right now (one at a time), if any. */
  open: { use_id: string; ticket_id: string; ticket_number: string } | null
}

/** A material marked on a job: open (not weighed yet) or closed (costed). */
export type MaterialUseView = {
  id: string
  ticket_id: string
  material_id: string
  material_name: string
  technician_id: string
  technician_name: string
  opened_at: string
  closed_at: string | null
  start_grams: number | null
  end_grams: number | null
  used_grams: number | null
  cost_per_gram: number | null
  total_cost: number | null
}

const n = (v: number | string | null): number | null => (v == null ? null : Number(v))

export async function loadMaterials(admin: Admin, tenantId: string): Promise<BenchMaterial[]> {
  const { data } = await admin
    .from('repair_materials')
    .select('id, name, last_cost_per_gram, is_active')
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .order('name')
  return (data ?? []).map((m) => ({
    id: m.id,
    name: m.name,
    last_cost_per_gram: n(m.last_cost_per_gram),
    is_active: m.is_active,
  }))
}

/** Every technician's holdings (or one technician's), with open marks. */
export async function loadHoldings(
  admin: Admin,
  tenantId: string,
  technicianId?: string,
): Promise<Array<BenchHolding & { technician_id: string }>> {
  let q = admin
    .from('repair_material_holdings')
    .select('material_id, technician_id, grams, avg_cost_per_gram, material:repair_materials(name)')
    .eq('tenant_id', tenantId)
  if (technicianId) q = q.eq('technician_id', technicianId)
  let u = admin
    .from('repair_material_uses')
    .select('id, ticket_id, material_id, technician_id, ticket:repair_tickets(ticket_number)')
    .eq('tenant_id', tenantId)
    .is('closed_at', null)
    .is('deleted_at', null)
  if (technicianId) u = u.eq('technician_id', technicianId)
  const [{ data: rows }, { data: open }] = await Promise.all([q, u])
  const openBy = new Map<string, NonNullable<typeof open>[number]>()
  for (const o of open ?? []) openBy.set(`${o.technician_id}:${o.material_id}`, o)
  return (rows ?? [])
    .map((h) => {
      const o = openBy.get(`${h.technician_id}:${h.material_id}`)
      return {
        technician_id: h.technician_id,
        material_id: h.material_id,
        name: h.material?.name ?? '',
        grams: Number(h.grams),
        avg_cost_per_gram: Number(h.avg_cost_per_gram),
        open: o ? { use_id: o.id, ticket_id: o.ticket_id, ticket_number: o.ticket?.ticket_number ?? '' } : null,
      }
    })
    .filter((h) => h.grams > 0 || h.open)
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** The materials marked on these tickets (open and weighed). */
export async function loadMaterialUses(
  admin: Admin,
  tenantId: string,
  ticketIds: readonly string[],
): Promise<MaterialUseView[]> {
  if (ticketIds.length === 0) return []
  const { data } = await admin
    .from('repair_material_uses')
    .select(
      'id, ticket_id, material_id, technician_id, opened_at, closed_at, start_grams, end_grams, used_grams, cost_per_gram, total_cost, material:repair_materials(name)',
    )
    .eq('tenant_id', tenantId)
    .in('ticket_id', [...ticketIds])
    .is('deleted_at', null)
    .order('opened_at', { ascending: true })
  const techIds = [...new Set((data ?? []).map((u) => u.technician_id))]
  const { data: profiles } = techIds.length
    ? await admin.from('profiles').select('id, full_name, email').in('id', techIds)
    : { data: [] }
  const names = new Map((profiles ?? []).map((p) => [p.id, profileLabel(p)]))
  return (data ?? []).map((u) => ({
    id: u.id,
    ticket_id: u.ticket_id,
    material_id: u.material_id,
    material_name: u.material?.name ?? '',
    technician_id: u.technician_id,
    technician_name: names.get(u.technician_id) ?? '',
    opened_at: u.opened_at,
    closed_at: u.closed_at,
    start_grams: n(u.start_grams),
    end_grams: n(u.end_grams),
    used_grams: n(u.used_grams),
    cost_per_gram: n(u.cost_per_gram),
    total_cost: n(u.total_cost),
  }))
}

export type WeighResult = { ok: true; used: number; cost: number } | { ok: false; error: MaterialError | 'failed' }

/** Weigh one open use (repair_material_weigh). */
export async function weighUse(args: {
  admin: Admin
  tenantId: string
  useId: string
  endGrams: number
  actor: string
}): Promise<WeighResult> {
  const { data, error } = await args.admin.rpc('repair_material_weigh', {
    p_tenant_id: args.tenantId,
    p_use_id: args.useId,
    p_end_grams: args.endGrams,
    p_actor: args.actor,
  })
  if (error) return { ok: false, error: materialErrorToken(error.message) }
  const row = data?.[0]
  return { ok: true, used: Number(row?.o_used_grams ?? 0), cost: Number(row?.o_total_cost ?? 0) }
}
