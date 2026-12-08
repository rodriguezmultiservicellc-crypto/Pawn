import 'server-only'

import type { Metadata } from 'next'
import type { UserCtx } from '@/lib/supabase/ctx'
import { productNameFor } from './product-name'

/** Every staff role (the staff layouts' gate). */
export const STAFF_LAYOUT_ROLES: ReadonlySet<string> = new Set([
  'owner',
  'chain_admin',
  'manager',
  'pawn_clerk',
  'repair_tech',
  'appraiser',
])

/** The browser tab says the product name of the shop's modules (Eddy, 2026-12-08). */
export async function shopTabTitle(ctx: UserCtx | null): Promise<Metadata> {
  if (!ctx?.tenantId) return {}
  const { data } = await ctx.supabase
    .from('tenants')
    .select('has_pawn, has_repair, has_retail')
    .eq('id', ctx.tenantId)
    .maybeSingle()
  return data ? { title: productNameFor(data) } : {}
}
