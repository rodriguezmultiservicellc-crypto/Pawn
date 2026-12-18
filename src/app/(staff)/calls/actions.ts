'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { setCallHandled } from '@/lib/voice/calls-server'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Mark a call the AI answered as handled, or open it again (patches/0317). Permission 'customers.phone_calls'. */
export async function setCallHandledAction(callId: string, handled: boolean): Promise<{ ok: boolean }> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const { userId } = await requirePermission(ctx.tenantId, 'customers.phone_calls')
  if (!UUID.test(callId) || typeof handled !== 'boolean') return { ok: false }
  const r = await setCallHandled(ctx.tenantId, callId, userId, handled)
  revalidatePath('/calls')
  // Already that way is fine: the page shows what is true now.
  return { ok: r !== null }
}
