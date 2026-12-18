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
  type TrayLastCount,
  type TrayOption,
} from './model'

export type FloorTray = {
  id: string
  code: string
  holds: string | null
  /** AVAILABLE pieces in it — what a count of the tray expects. */
  pieces: number
  costValue: number
  /** The last closed count of exactly this tray (patches/0305). */
  lastCount: TrayLastCount | null
  /** A count of this tray still open. */
  openCountId: string | null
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
  /** Days a tray's last count stays recent (patches/0305). */
  count_stale_days: number
  fixtures: FloorFixture[]
}

/** The store's drawing (null = none drawn yet). A failed read THROWS. */
export async function loadFloorPlan(tenantId: string): Promise<FloorPlan | null> {
  const admin = createAdminClient()
  const { data: plan, error } = await admin
    .from('floor_plans')
    .select('id, name, width_ft, depth_ft, version, updated_at, count_stale_days')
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

  const sums = new Map((sumRes.data ?? []).map((row) => [row.tray_id, row]))

  const traysBy = new Map<string, FloorTray[]>()
  for (const t of trayRes.data ?? []) {
    const c = sums.get(t.id)
    const list = traysBy.get(t.fixture_id) ?? []
    list.push({
      id: t.id,
      code: t.code,
      holds: t.holds,
      pieces: c?.pieces ?? 0,
      costValue: Number(c?.cost_value ?? 0),
      lastCount:
        c?.last_count_id && c.last_count_at
          ? {
              id: c.last_count_id,
              number: c.last_count_number ?? '',
              at: c.last_count_at,
              expected: c.last_expected ?? 0,
              missing: c.last_missing ?? 0,
              unexpected: c.last_unexpected ?? 0,
            }
          : null,
      openCountId: c?.open_count_id ?? null,
    })
    traysBy.set(t.fixture_id, list)
  }

  return {
    name: plan.name,
    width_ft: Number(plan.width_ft),
    depth_ft: Number(plan.depth_ft),
    version: plan.version,
    updatedAt: plan.updated_at,
    count_stale_days: plan.count_stale_days,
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

/** Pieces whose Shelf / tray names no tray of their Location, grouped. */
export type UnplacedGroup = { location: InventoryLocation; shelfKey: string; shelf: string; pieces: number }

/** A failed read THROWS (an empty list would say "all placed"). */
export async function loadUnplaced(tenantId: string): Promise<UnplacedGroup[]> {
  const admin = createAdminClient()
  const { data, error } = await admin.rpc('floor_unplaced', { p_tenant: tenantId })
  if (error) throw new Error(`floor unplaced read failed: ${error.message}`)
  return (data ?? []).map((g) => ({ location: g.location, shelfKey: g.shelf_key, shelf: g.shelf, pieces: g.pieces }))
}

/** What putting ONE piece in a tray did (patches/0306). */
export type PlaceResult =
  | {
      ok: true
      result: 'placed' | 'already'
      fromLocation: InventoryLocation
      fromShelf: string | null
      toLocation: InventoryLocation
      trayCode: string
    }
  | { ok: false; error: 'not_found' | 'not_on_hand' | 'tray_not_found' | 'failed'; status?: string }

/** Fill a tray: one piece in. The caller checked 'inventory.floor_plan'. */
export async function placePieceInTray(input: {
  tenantId: string
  userId: string
  trayId: string
  itemId: string
}): Promise<PlaceResult> {
  const admin = createAdminClient()
  const { data, error } = await admin.rpc('floor_place_piece', {
    p_tenant: input.tenantId,
    p_user: input.userId,
    p_tray: input.trayId,
    p_item: input.itemId,
  })
  if (error) {
    const m = error.message
    if (m.includes('floor_piece_not_found')) return { ok: false, error: 'not_found' }
    const onHand = /floor_piece_not_on_hand:(\w+)/.exec(m)
    if (onHand) return { ok: false, error: 'not_on_hand', status: onHand[1] }
    if (m.includes('floor_tray_not_found')) return { ok: false, error: 'tray_not_found' }
    console.error('[floor-plan] place failed', m)
    return { ok: false, error: 'failed' }
  }
  const row = (data ?? [])[0]
  if (!row) return { ok: false, error: 'failed' }
  return {
    ok: true,
    result: row.result === 'already' ? 'already' : 'placed',
    fromLocation: row.from_location,
    fromShelf: row.from_shelf,
    toLocation: row.to_location,
    trayCode: row.tray_code,
  }
}

/** Move one group of pieces into a tray. Returns how many moved, or null. */
export async function movePiecesToTray(input: {
  tenantId: string
  userId: string
  location: InventoryLocation
  shelfKey: string
  trayId: string
}): Promise<number | null> {
  const admin = createAdminClient()
  const { data, error } = await admin.rpc('floor_move_pieces', {
    p_tenant: input.tenantId,
    p_user: input.userId,
    p_location: input.location,
    p_shelf_key: input.shelfKey,
    p_tray: input.trayId,
  })
  if (error) {
    console.error('[floor-plan] move failed', error.message)
    return null
  }
  return data as number
}
