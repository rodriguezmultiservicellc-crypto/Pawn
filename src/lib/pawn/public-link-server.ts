import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { logAudit } from '@/lib/audit'
import { newPawnToken } from './public-link'

/**
 * The customer page link of a pawn ticket (/p/<token>, patches/0127):
 * read, make, revoke. loan_public_links has no staff policy — the caller
 * passes the service-role client AFTER its role check (or a cron).
 * `userId` is null when a reminder made the link.
 */

type Admin = SupabaseClient<Database>

export async function livePawnToken(admin: Admin, tenantId: string, loanId: string): Promise<string | null> {
  const { data } = await admin
    .from('loan_public_links')
    .select('token')
    .eq('tenant_id', tenantId)
    .eq('loan_id', loanId)
    .is('revoked_at', null)
    .maybeSingle()
  return data?.token ?? null
}

export async function createPawnToken(
  admin: Admin,
  tenantId: string,
  loanId: string,
  userId: string | null,
): Promise<string | null> {
  const token = newPawnToken()
  const { error } = await admin
    .from('loan_public_links')
    .insert({ tenant_id: tenantId, loan_id: loanId, token, created_by: userId })
  if (error) {
    // Two at once: the other one made it.
    if (error.code === '23505') return livePawnToken(admin, tenantId, loanId)
    console.error('[pawn-link] insert failed', error.message)
    return null
  }
  await logAudit({ tenantId, userId, action: 'pawn_link_create', tableName: 'loan_public_links', recordId: loanId })
  return token
}

/** The live link, made now if the ticket has none. */
export async function ensurePawnToken(
  admin: Admin,
  tenantId: string,
  loanId: string,
  userId: string | null,
): Promise<string | null> {
  return (await livePawnToken(admin, tenantId, loanId)) ?? (await createPawnToken(admin, tenantId, loanId, userId))
}

export async function revokePawnTokens(admin: Admin, tenantId: string, loanId: string, userId: string): Promise<void> {
  await admin
    .from('loan_public_links')
    .update({ revoked_at: new Date().toISOString(), revoked_by: userId })
    .eq('tenant_id', tenantId)
    .eq('loan_id', loanId)
    .is('revoked_at', null)
}
