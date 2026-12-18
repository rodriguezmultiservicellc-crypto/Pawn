'use server'

import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { matchCaller, type CallerMatch } from '@/lib/ringcentral/server'
import { todayInTimezone } from '@/lib/jurisdictions/rules'

/**
 * The caller pop of the RingCentral softphone (patches/0324): who is this
 * ringing number? Permission 'customers.softphone' and the store's switch;
 * the store is the active one, never the browser's. Never throws: a failed
 * read answers `null` and the pop shows the number alone.
 */
export async function matchCallerAction(raw: string): Promise<{ matches: CallerMatch[] | null }> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  await requirePermission(ctx.tenantId, 'customers.softphone')
  if (typeof raw !== 'string' || raw.length > 40) return { matches: [] }
  try {
    const { data } = await createAdminClient()
      .from('tenants')
      .select('has_phone_system, has_pawn, has_retail, timezone')
      .eq('id', ctx.tenantId)
      .maybeSingle()
    if (!data?.has_phone_system) return { matches: [] }
    // Open pawns / active layaways ride along only where the person could
    // open them on their own screens (rule 16 module switch + the key).
    return {
      matches: await matchCaller(ctx.tenantId, raw, {
        pawns: !!data.has_pawn && ctx.can('pawn.tickets'),
        layaways: !!data.has_retail && ctx.can('pos.sell'),
        today: todayInTimezone(data.timezone),
      }),
    }
  } catch (e) {
    console.error('[ringcentral] match', e instanceof Error ? e.message : e)
    return { matches: null }
  }
}
