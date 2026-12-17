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
import { cleanPlan, type PlanError, type PlanInput, type SaveError } from '@/lib/floor-plan/model'
import { loadTrayPieces, saveFloorPlan, type TrayPiece } from '@/lib/floor-plan/server'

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
