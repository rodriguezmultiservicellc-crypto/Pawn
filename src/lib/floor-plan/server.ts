import 'server-only'

/**
 * Floor plan reads and the save (patches/0304). The three tables have RLS on
 * with NO policy: every call here runs with the service role, so the CALLER
 * checks first (requireStaff to look, 'inventory.floor_plan' to save).
 */

import { createAdminClient } from '@/lib/supabase/admin'
import type { Json } from '@/types/database'
import {
  FIXTURE_KINDS,
  saveErrorOf,
  type FixtureKind,
  type InventoryLocation,
  type PlanInput,
  type SaveError,
  type TrayOption,
} from './model'

export type FloorTray = {
  id: string
  code: string
  holds: string | null
  pieces: number
  costValue: number
}

export type FloorFixture = {
  id: string
  kind: FixtureKind
  code: string
  name: string | null
  location: InventoryLocation | null
  x_ft: number
  y_ft: number
  width_ft: number
  depth_ft: number
  trays_per_row: number
  trays: FloorTray[]
}

export type FloorPlan = {
  name: string
  width_ft: number
  depth_ft: number
  version: number
  updatedAt: string | null
  fixtures: FloorFixture[]
}

/** The store's drawing (null = none drawn yet). A failed read THROWS. */
export async function loadFloorPlan(tenantId: string): Promise<FloorPlan | null> {
  const admin = createAdminClient()
  const { data: plan, error } = await admin
    .from('floor_plans')
    .select('id, name, width_ft, depth_ft, version, updated_at')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (error) throw new Error(`floor plan read failed: ${error.message}`)
  if (!plan) return null

  const [fixRes, trayRes, sumRes] = await Promise.all([
    admin
      .from('floor_fixtures')
      .select('id, kind, code, name, location, x_ft, y_ft, width_ft, depth_ft, trays_per_row, position')
      .eq('tenant_id', tenantId)
      .eq('plan_id', plan.id)
      .is('deleted_at', null)
      .order('position'),
    admin
      .from('floor_trays')
      .select('id, fixture_id, code, holds, position')
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
      .order('position'),
    admin.rpc('floor_plan_summary', { p_tenant: tenantId }),
  ])
  if (fixRes.error) throw new Error(`floor fixtures read failed: ${fixRes.error.message}`)
  if (trayRes.error) throw new Error(`floor trays read failed: ${trayRes.error.message}`)
  if (sumRes.error) throw new Error(`floor summary read failed: ${sumRes.error.message}`)

  const counts = new Map<string, { pieces: number; cost: number }>()
  for (const s of sumRes.data ?? []) counts.set(s.tray_id, { pieces: s.pieces, cost: Number(s.cost_value) })

  const traysBy = new Map<string, FloorTray[]>()
  for (const t of trayRes.data ?? []) {
    const c = counts.get(t.id)
    const list = traysBy.get(t.fixture_id) ?? []
    list.push({ id: t.id, code: t.code, holds: t.holds, pieces: c?.pieces ?? 0, costValue: c?.cost ?? 0 })
    traysBy.set(t.fixture_id, list)
  }

  return {
    name: plan.name,
    width_ft: Number(plan.width_ft),
    depth_ft: Number(plan.depth_ft),
    version: plan.version,
    updatedAt: plan.updated_at,
    fixtures: (fixRes.data ?? [])
      .filter((f) => (FIXTURE_KINDS as readonly string[]).includes(f.kind))
      .map((f) => ({
        id: f.id,
        kind: f.kind as FixtureKind,
        code: f.code,
        name: f.name,
        location: f.location,
        x_ft: Number(f.x_ft),
        y_ft: Number(f.y_ft),
        width_ft: Number(f.width_ft),
        depth_ft: Number(f.depth_ft),
        trays_per_row: f.trays_per_row,
        trays: traysBy.get(f.id) ?? [],
      })),
  }
}

/**
 * The trays the item form offers (empty = the store has no drawing, the form
 * stays as it was). For the FORM a failed read gives [] (it then shows the
 * free-text box); for a SAVE pass `strict` — a failed read throws (rule 53).
 */
export async function loadTrayOptions(tenantId: string, opts: { strict?: boolean } = {}): Promise<TrayOption[]> {
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('floor_trays')
    .select('code, holds, position, floor_fixtures!inner(code, name, location, position, deleted_at)')
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .is('floor_fixtures.deleted_at', null)
  if (error || !data) {
    if (opts.strict) throw new Error(`floor trays read failed: ${error?.message ?? 'no data'}`)
    return []
  }
  return data
    .filter((t) => t.floor_fixtures.location !== null)
    .sort(
      (a, b) =>
        a.floor_fixtures.position - b.floor_fixtures.position || a.position - b.position,
    )
    .map((t) => ({
      code: t.code,
      location: t.floor_fixtures.location as InventoryLocation,
      fixtureCode: t.floor_fixtures.code,
      fixtureName: t.floor_fixtures.name,
      holds: t.holds,
    }))
}

export type TrayPiece = {
  id: string
  sku: string
  description: string
  status: string
  listPrice: number | null
}

export async function loadTrayPieces(tenantId: string, trayId: string): Promise<TrayPiece[] | null> {
  const admin = createAdminClient()
  const { data, error } = await admin.rpc('floor_tray_pieces', { p_tenant: tenantId, p_tray: trayId })
  if (error) return null
  return (data ?? []).map((p) => ({
    id: p.id,
    sku: p.sku,
    description: p.description,
    status: p.status,
    listPrice: p.list_price === null ? null : Number(p.list_price),
  }))
}

export async function saveFloorPlan(input: {
  tenantId: string
  userId: string
  expectVersion: number
  plan: PlanInput
}): Promise<{ ok: true; version: number } | { ok: false; error: SaveError; code?: string; pieces?: number }> {
  const admin = createAdminClient()
  const { data, error } = await admin.rpc('floor_plan_save', {
    p_tenant: input.tenantId,
    p_user: input.userId,
    p_expect_version: input.expectVersion,
    p_plan: JSON.parse(JSON.stringify(input.plan)) as Json,
  })
  if (error) {
    const e = saveErrorOf(error.message)
    if (e.error === 'failed') console.error('[floor-plan] save failed', error.message)
    return { ok: false, ...e }
  }
  return { ok: true, version: data as number }
}
