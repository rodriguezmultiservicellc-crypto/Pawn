import 'server-only'

/**
 * What the ticket page shows about same-day principal changes (patches/0278):
 * whether this person may change it now (the database's own check,
 * p_check_only), the changes made, and whether the ticket must be printed
 * again. loan_principal_changes has RLS on and NO policy: read with the
 * service role, for this shop's loan only, after the page's own checks.
 * A failed read offers nothing (never "allowed" on a guess).
 */

import { createAdminClient } from '@/lib/supabase/admin'

export type PrincipalChangeView = {
  allowed: boolean
  history: Array<{ id: string; old: number; next: number; reason: string; by: string | null; at: string }>
  reprintNeeded: boolean
}

export async function loadPrincipalChange(args: {
  tenantId: string
  loanId: string
  canChange: boolean
  printedAt: string | null
  isPrinted: boolean
}): Promise<PrincipalChangeView> {
  const admin = createAdminClient()
  const [{ data: rows, error }, check] = await Promise.all([
    admin
      .from('loan_principal_changes')
      .select('id, old_principal, new_principal, reason, changed_by, created_at')
      .eq('tenant_id', args.tenantId)
      .eq('loan_id', args.loanId)
      .order('created_at', { ascending: true }),
    args.canChange
      ? admin.rpc('loan_principal_change', {
          p_tenant_id: args.tenantId,
          p_loan_id: args.loanId,
          p_new_principal: 0,
          p_reason: '',
          p_actor: '00000000-0000-0000-0000-000000000000',
          p_check_only: true,
        })
      : Promise.resolve({ data: null, error: null }),
  ])
  if (error) console.error('[pawn.principal] history', error.message)
  if (check.error) console.error('[pawn.principal] check', check.error.message)
  const list = rows ?? []
  const people = [...new Set(list.map((r) => r.changed_by))]
  const names = new Map<string, string>()
  if (people.length > 0) {
    const { data: profiles } = await admin.from('profiles').select('id, full_name, username').in('id', people)
    for (const p of profiles ?? []) names.set(p.id, p.full_name || p.username || '')
  }
  const last = list.at(-1)
  return {
    allowed: args.canChange && check.data === 'ok',
    history: list.map((r) => ({
      id: r.id,
      old: Number(r.old_principal),
      next: Number(r.new_principal),
      reason: r.reason,
      by: names.get(r.changed_by) || null,
      at: r.created_at,
    })),
    // The customer signs the ticket with the NEW amount: printed after the last change.
    reprintNeeded:
      !!last && (!args.isPrinted || !args.printedAt || Date.parse(args.printedAt) < Date.parse(last.created_at)),
  }
}
