'use server'

/**
 * The store floor plan (patches/0304; Eddy, 2026-12-17). Saving the drawing
 * = permission 'inventory.floor_plan' (managers by default; owner and chain
 * admin always). Looking at a tray's pieces = any staff member. The tables
 * have no policy: the service role reads and writes after the check.
 */

import { revalidatePath } from 'next/cache'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission, requireStaff } from '@/lib/supabase/guards'
import { logAudit } from '@/lib/audit'
import { resolveScan } from '@/lib/labels/resolve'
import {
  cleanPlan,
  PLACE_LOCATIONS,
  type InventoryLocation,
  type PlanError,
  type PlanInput,
  type SaveError,
} from '@/lib/floor-plan/model'
import {
  loadTrayPieces,
  movePiecesToTray,
  placePieceInTray,
  saveFloorPlan,
  type TrayPiece,
} from '@/lib/floor-plan/server'

export type SaveFloorPlanResult =
  | { ok: true; version: number }
  | { ok: false; error: SaveError | PlanError | 'not_signed_in'; code?: string; pieces?: number }

export async function saveFloorPlanAction(input: {
  expectVersion: number
  plan: PlanInput
}): Promise<SaveFloorPlanResult> {
  const ctx = await getCtx()
  if (!ctx?.tenantId) return { ok: false, error: 'not_signed_in' }
  const tenantId = ctx.tenantId
  const { userId } = await requirePermission(tenantId, 'inventory.floor_plan')

  const clean = cleanPlan(input.plan)
  if (!clean.ok) return { ok: false, error: clean.error, code: clean.code }
  const expect = Number.isInteger(input.expectVersion) && input.expectVersion > 0 ? input.expectVersion : 0

  const res = await saveFloorPlan({ tenantId, userId, expectVersion: expect, plan: clean.plan })
  if (!res.ok) return res

  await logAudit({
    tenantId,
    userId,
    action: 'floor_plan_save',
    tableName: 'floor_plans',
    // One drawing per store: the store's id names it.
    recordId: tenantId,
    changes: {
      version: res.version,
      room: { name: clean.plan.name, width_ft: clean.plan.width_ft, depth_ft: clean.plan.depth_ft },
      fixtures: clean.plan.fixtures.map((f) => ({
        code: f.code,
        kind: f.kind,
        location: f.location,
        trays: f.trays.map((t) => t.code),
      })),
    },
  })
  revalidatePath('/inventory/floor-plan')
  return { ok: true, version: res.version }
}

export async function trayPiecesAction(
  trayId: string,
): Promise<{ ok: true; pieces: TrayPiece[] } | { ok: false }> {
  const ctx = await getCtx()
  if (!ctx?.tenantId) return { ok: false }
  await requireStaff(ctx.tenantId)
  if (!/^[0-9a-f-]{36}$/i.test(trayId)) return { ok: false }
  const pieces = await loadTrayPieces(ctx.tenantId, trayId)
  return pieces ? { ok: true, pieces } : { ok: false }
}

/** What one read did on "Fill this tray" (patches/0306). */
export type FillTrayResult =
  | {
      ok: true
      result: 'placed' | 'already'
      sku: string
      description: string
      fromLocation: InventoryLocation
      fromShelf: string | null
      viaTag: boolean
    }
  | {
      ok: false
      error: 'not_found' | 'pledged' | 'not_inventory' | 'not_on_hand' | 'tag_not_linked' | 'tag_retired' | 'failed'
      sku?: string
      status?: string
    }

/**
 * Fill a tray: ONE read (an RFID tag, a barcode, a SKU or number) → that
 * piece's Location and Shelf / tray become the tray's. Permission
 * 'inventory.floor_plan'; every piece moved is its own audit row.
 */
export async function fillTrayAction(trayId: string, raw: string): Promise<FillTrayResult> {
  const ctx = await getCtx()
  if (!ctx?.tenantId) return { ok: false, error: 'failed' }
  const tenantId = ctx.tenantId
  const { supabase, userId } = await requirePermission(tenantId, 'inventory.floor_plan')
  if (!/^[0-9a-f-]{36}$/i.test(trayId)) return { ok: false, error: 'failed' }
  const code = String(raw ?? '').trim().slice(0, 200)
  if (!code) return { ok: false, error: 'not_found' }

  const hit = await resolveScan(supabase, tenantId, code)
  if (hit.kind === 'none') {
    if (hit.tag?.status === 'retired' || hit.tag?.status === 'lost') return { ok: false, error: 'tag_retired' }
    if (hit.tag) return { ok: false, error: 'tag_not_linked' }
    return { ok: false, error: 'not_found' }
  }
  if (hit.kind === 'collateral') return { ok: false, error: 'pledged' }
  if (hit.kind !== 'inventory') return { ok: false, error: 'not_inventory' }

  const r = await placePieceInTray({ tenantId, userId, trayId, itemId: hit.id })
  if (!r.ok) {
    if (r.error === 'not_on_hand') return { ok: false, error: 'not_on_hand', sku: hit.sku, status: r.status }
    return { ok: false, error: r.error === 'not_found' ? 'not_found' : 'failed', sku: hit.sku }
  }
  if (r.result === 'placed') {
    await logAudit({
      tenantId,
      userId,
      action: 'floor_plan_place_piece',
      tableName: 'inventory_items',
      recordId: hit.id,
      changes: {
        from_location: r.fromLocation,
        from_shelf: r.fromShelf,
        to_location: r.toLocation,
        to_shelf: r.trayCode,
        tray_id: trayId,
        via_tag: hit.viaTag === true,
      },
    })
  }
  return {
    ok: true,
    result: r.result,
    sku: hit.sku,
    description: hit.description,
    fromLocation: r.fromLocation,
    fromShelf: r.fromShelf,
    viaTag: hit.viaTag === true,
  }
}

/** Find a piece on the drawing: where its Location and Shelf / tray say it is. */
export type FindPieceResult =
  | {
      ok: true
      id: string
      sku: string
      description: string
      status: string
      location: InventoryLocation
      shelf: string | null
    }
  | { ok: false; error: 'not_found' | 'pledged' | 'not_inventory' | 'failed' }

export async function findPieceAction(raw: string): Promise<FindPieceResult> {
  const ctx = await getCtx()
  if (!ctx?.tenantId) return { ok: false, error: 'failed' }
  const tenantId = ctx.tenantId
  const { supabase } = await requireStaff(tenantId)
  const code = String(raw ?? '').trim().slice(0, 200)
  if (!code) return { ok: false, error: 'not_found' }

  const hit = await resolveScan(supabase, tenantId, code)
  if (hit.kind === 'none') return { ok: false, error: 'not_found' }
  if (hit.kind === 'collateral') return { ok: false, error: 'pledged' }
  if (hit.kind !== 'inventory') return { ok: false, error: 'not_inventory' }

  const { data, error } = await supabase
    .from('inventory_items')
    .select('location, shelf_location')
    .eq('tenant_id', tenantId)
    .eq('id', hit.id)
    .maybeSingle()
  if (error || !data) return { ok: false, error: 'failed' }
  return {
    ok: true,
    id: hit.id,
    sku: hit.sku,
    description: hit.description,
    status: hit.status,
    location: data.location,
    shelf: data.shelf_location,
  }
}

/**
 * "Not on the plan" → Move to tray: every on-hand piece of one
 * (Location, shelf name) group goes into the chosen tray. Permission
 * 'inventory.floor_plan', audited with what moved.
 */
export async function movePiecesToTrayAction(input: {
  location: string
  shelfKey: string
  trayId: string
}): Promise<{ ok: true; moved: number } | { ok: false }> {
  const ctx = await getCtx()
  if (!ctx?.tenantId) return { ok: false }
  const tenantId = ctx.tenantId
  const { userId } = await requirePermission(tenantId, 'inventory.floor_plan')

  const location = PLACE_LOCATIONS.find((l) => l === input.location)
  const shelfKey = typeof input.shelfKey === 'string' ? input.shelfKey.trim().toLowerCase().slice(0, 200) : ''
  if (!location || !shelfKey || !/^[0-9a-f-]{36}$/i.test(input.trayId)) return { ok: false }

  const moved = await movePiecesToTray({ tenantId, userId, location, shelfKey, trayId: input.trayId })
  if (moved === null) return { ok: false }

  await logAudit({
    tenantId,
    userId,
    action: 'floor_plan_move_pieces',
    tableName: 'inventory_items',
    recordId: input.trayId,
    changes: { from_location: location, from_shelf: shelfKey, to_tray_id: input.trayId, moved },
  })
  revalidatePath('/inventory/floor-plan')
  return { ok: true, moved }
}
