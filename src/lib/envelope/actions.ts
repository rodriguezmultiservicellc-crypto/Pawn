'use server'

import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requireRoleInTenant } from '@/lib/supabase/guards'
import type { TenantRole } from '@/types/database-aliases'

/** Everyone who opens a repair ticket or a layaway at the counter. */
const ENVELOPE_ROLES: ReadonlyArray<TenantRole> = [
  'owner',
  'chain_admin',
  'manager',
  'pawn_clerk',
  'repair_tech',
]

/**
 * The next envelope number of the ACTIVE shop (patches/0188): four digits,
 * one counter for repairs and layaways, never one already on an open repair
 * or an active layaway. Asked for by the envelope popup when the clerk has no
 * envelope number; a number handed out and never saved is simply skipped.
 */
export async function nextEnvelopeNumberAction(): Promise<
  { ok: true; number: string } | { ok: false; error: 'exhausted' | 'generic' }
> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const { supabase } = await requireRoleInTenant(ctx.tenantId, ENVELOPE_ROLES)

  const { data, error } = await supabase.rpc('envelope_number_next', { p_tenant_id: ctx.tenantId })
  if (error || typeof data !== 'string') {
    console.error('[envelope.next]', error?.message ?? 'no number')
    return { ok: false, error: error?.message.includes('envelope_numbers_exhausted') ? 'exhausted' : 'generic' }
  }
  return { ok: true, number: data }
}
