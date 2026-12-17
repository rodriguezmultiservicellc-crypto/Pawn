import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requireStaff } from '@/lib/supabase/guards'
import { loadFloorPlan, loadUnplaced, type UnplacedGroup } from '@/lib/floor-plan/server'
import FloorPlanContent from './content'

export const dynamic = 'force-dynamic'

/**
 * /inventory/floor-plan — the store's drawing: showcases, wall cases, the
 * vault and their trays, with how many pieces each tray holds (patches/0304;
 * PLAN-2026-12-17-store-floor-plan.md, phase F1). Every staff member looks;
 * drawing it is 'inventory.floor_plan'. ?tray=<code> opens on that tray.
 */
export default async function FloorPlanPage({
  searchParams,
}: {
  searchParams: Promise<{ tray?: string }>
}) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const tenantId = ctx.tenantId
  await requireStaff(tenantId)
  const { tray } = await searchParams

  const { data: tenant } = await ctx.supabase
    .from('tenants')
    .select('tenant_type')
    .eq('id', tenantId)
    .maybeSingle()

  const plan = tenant?.tenant_type === 'chain_hq' ? null : await loadFloorPlan(tenantId)
  // Pieces whose shelf name is not on the plan (patches/0305). A failed read
  // is a line on the card, never "all placed".
  let unplaced: UnplacedGroup[] | null = []
  if (plan) {
    try {
      unplaced = await loadUnplaced(tenantId)
    } catch (e) {
      console.error('[floor-plan]', e)
      unplaced = null
    }
  }

  return (
    <FloorPlanContent
      plan={plan}
      chainHq={tenant?.tenant_type === 'chain_hq'}
      canEdit={ctx.can('inventory.floor_plan')}
      canCount={ctx.can('inventory.count')}
      unplaced={unplaced}
      nowIso={new Date().toISOString()}
      openTray={typeof tray === 'string' ? tray.slice(0, 60) : null}
    />
  )
}
