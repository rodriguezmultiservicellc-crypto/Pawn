import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { loadApprovalQueue, type ApprovalRow } from '@/lib/storefront/approval-server'
import WebsiteApprovalsContent from './content'

export const dynamic = 'force-dynamic'

/**
 * /admin/website-approvals — Sol approves every website before it goes live
 * (patches/0265; Eddy, 2026-12-16). Superadmin only; the sites table has no
 * policy, read with the service role after the check. A failed read shows an
 * error, never an empty queue (rule 53).
 */
export default async function WebsiteApprovalsPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (ctx.globalRole !== 'superadmin') redirect('/no-tenant')
  let rows: ApprovalRow[] | null = null
  try {
    rows = await loadApprovalQueue()
  } catch (e) {
    console.error('[admin.website-approvals] read', e instanceof Error ? e.message : e)
  }
  return <WebsiteApprovalsContent rows={rows} />
}
