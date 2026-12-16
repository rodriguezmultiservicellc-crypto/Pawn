'use server'

import { revalidatePath } from 'next/cache'
import { requireSuperAdmin } from '@/lib/supabase/guards'
import { decideSiteApproval, type DecideError } from '@/lib/storefront/approval-server'

/**
 * Admin > Website approvals (patches/0265): the superadmin approves or
 * declines a store's website going live, or withdraws an approval. The
 * decision, its billing (approval starts it) and both audit rows are
 * decideSiteApproval — the one place a decision is made.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function decideWebsiteAction(input: {
  siteId: string
  decision: 'approve' | 'decline'
  reason: string | null
  expect: 'pending' | 'approved'
}): Promise<{ ok: true } | { ok: false; error: DecideError }> {
  const { userId } = await requireSuperAdmin()
  const i = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  if (typeof i.siteId !== 'string' || !UUID.test(i.siteId)) return { ok: false, error: 'not_found' }
  if (i.decision !== 'approve' && i.decision !== 'decline') return { ok: false, error: 'generic' }
  if (i.expect !== 'pending' && i.expect !== 'approved') return { ok: false, error: 'changed' }
  // Approving is only for a waiting site; an approved one is only withdrawn.
  if (i.decision === 'approve' && i.expect !== 'pending') return { ok: false, error: 'changed' }
  const r = await decideSiteApproval({
    siteId: i.siteId,
    decision: i.decision,
    reason: typeof i.reason === 'string' ? i.reason : null,
    expect: i.expect,
    actorId: userId,
  })
  revalidatePath('/admin/website-approvals')
  return r.ok ? { ok: true } : r
}
