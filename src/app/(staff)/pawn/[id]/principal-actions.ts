'use server'

/**
 * Change a pawn ticket's principal the same day (patches/0278; Eddy,
 * 2026-12-16): permission 'pawn.change_principal' (managers by default), the
 * pawn module on, the drawer that takes pawn money open (the difference is
 * cash in or out), then loan_principal_change() decides everything else —
 * this action never repeats its rules. The ticket must then be printed again
 * and signed (the ticket page asks).
 */

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { requireOpenRegister } from '@/lib/pos/registers-server'
import { registerClosedCode } from '@/lib/pos/register-errors'
import { parsePrincipal, readPrincipalAnswer, type PrincipalChangeRefusal } from '@/lib/pawn/principal-change'

export type PrincipalChangeResult =
  | { ok: true }
  | { ok: false; error: PrincipalChangeRefusal | 'register_closed' | 'failed'; detail?: string | null }

export async function changePrincipalAction(loanId: string, amount: string, reason: string): Promise<PrincipalChangeResult> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  const { data: loan } = await ctx.supabase
    .from('loans')
    .select('id, tenant_id, principal, ticket_number')
    .eq('id', loanId)
    .is('deleted_at', null)
    .maybeSingle()
  if (!loan) return { ok: false, error: 'not_found' }
  const { data: tenant } = await ctx.supabase.from('tenants').select('has_pawn').eq('id', loan.tenant_id).maybeSingle()
  if (!tenant?.has_pawn) redirect('/dashboard')
  const { userId } = await requirePermission(loan.tenant_id, 'pawn.change_principal')

  const newPrincipal = parsePrincipal(amount)
  if (newPrincipal === null) return { ok: false, error: 'bad_amount' }
  const why = (reason ?? '').trim()
  if (why.length < 3 || why.length > 500) return { ok: false, error: 'bad_reason' }

  // The difference goes into or out of the pawn drawer (rule 24).
  const drawer = await requireOpenRegister(loan.tenant_id, 'pawn')
  if (!drawer.ok) return { ok: false, error: 'register_closed', detail: registerClosedCode(drawer.registerName) }

  const { data, error } = await createAdminClient().rpc('loan_principal_change', {
    p_tenant_id: loan.tenant_id,
    p_loan_id: loan.id,
    p_new_principal: newPrincipal,
    p_reason: why,
    p_actor: userId,
    p_check_only: false,
  })
  if (error) {
    console.error('[pawn.principal] change', error.message)
    return { ok: false, error: 'failed' }
  }
  const answer = readPrincipalAnswer(String(data))
  if (!answer.ok) return { ok: false, error: answer.code, detail: answer.detail }

  await logAudit({
    tenantId: loan.tenant_id,
    userId,
    action: 'update',
    tableName: 'loans',
    recordId: loan.id,
    changes: { kind: 'principal_change', ticket_number: loan.ticket_number, old: Number(loan.principal), new: newPrincipal, reason: why },
  })
  revalidatePath(`/pawn/${loan.id}`)
  revalidatePath('/pawn')
  return { ok: true }
}
