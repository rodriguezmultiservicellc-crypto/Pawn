import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { createAdminClient } from '@/lib/supabase/admin'
import { resolveImportRole } from '@/lib/imports/access'
import XpawnLoansImportContent from './content'

export const dynamic = 'force-dynamic'

/**
 * /settings/import/pawn-loans — xPawn pawn tickets (Tickets / Items /
 * PawnPayments .xls) → Pawn loans. Owner / manager / chain_admin of a shop
 * with pawn on, like /api/imports/xpawn-loans.
 */
export default async function XpawnLoansImportPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')

  const { data: tenant } = await ctx.supabase.from('tenants').select('has_pawn').eq('id', ctx.tenantId).maybeSingle()
  if (!tenant?.has_pawn) redirect('/settings/import')
  if (!(await resolveImportRole(ctx))) redirect('/settings')

  // The last finished import, so its report can be printed again (role checked above).
  const { data: last } = await createAdminClient()
    .from('xpawn_import_runs')
    .select('id, finished_at, result')
    .eq('tenant_id', ctx.tenantId)
    .eq('status', 'done')
    .order('finished_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  const lastRun = last?.finished_at
    ? { id: last.id, finishedAt: last.finished_at, ok: (last.result as { ok?: boolean } | null)?.ok === true }
    : null

  return <XpawnLoansImportContent lastRun={lastRun} />
}
