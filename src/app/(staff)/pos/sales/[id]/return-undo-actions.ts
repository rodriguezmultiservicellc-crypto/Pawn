'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { fillVoidReason } from '@/lib/voids/reason-server'

export type UndoReturnResult = { ok: true } | { ok: false; error: string }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The refusals return_undo() raises that the dialog explains. */
const UNDO_ERRORS =
  /(return_not_found|return_already_undone|return_undo_sale_state|return_undo_consignment|return_undo_loyalty|return_undo_card_sending|return_undo_repaid_bad|return_undo_repaid_sum|return_undo_credit_spent|return_undo_item_moved|void_reason_required)/

/**
 * Undo a return (patches/0212; Eddy, 2026-12-09). The sale is sold again, a
 * card refund still waiting for tonight is canceled, store credit is taken
 * back, and the money that went out comes back the ways the clerk recorded
 * (`repaid`, [{method, amount}]). All of it in return_undo(), one
 * transaction. 'pos.return_undo' (managers by default).
 */
export async function undoReturnAction(formData: FormData): Promise<UndoReturnResult> {
  // Settings > General / 'settings.void_without_reason' (patches/0208).
  await fillVoidReason(formData)
  const returnId = String(formData.get('return_id') ?? '')
  const reason = String(formData.get('reason') ?? '').trim()
  let repaid: unknown = []
  try {
    repaid = JSON.parse(String(formData.get('repaid') ?? '[]'))
  } catch {
    return { ok: false, error: 'return_undo_repaid_bad' }
  }
  if (!UUID_RE.test(returnId) || !Array.isArray(repaid) || reason.length > 2000) {
    return { ok: false, error: 'return_undo_repaid_bad' }
  }

  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  // The return as this person can see it (RLS): it gives the shop.
  const { data: ret } = await ctx.supabase
    .from('returns')
    .select('id, tenant_id, sale_id')
    .eq('id', returnId)
    .is('deleted_at', null)
    .maybeSingle()
  if (!ret) return { ok: false, error: 'return_not_found' }
  const { userId } = await requirePermission(ret.tenant_id, 'pos.return_undo')

  // Guard first, service role second (rule 10). The function checks again.
  const { error } = await createAdminClient().rpc('return_undo', {
    p_tenant_id: ret.tenant_id,
    p_user_id: userId,
    p_return_id: ret.id,
    p_reason: reason,
    p_repaid: repaid as never,
  })
  if (error) {
    const m = UNDO_ERRORS.exec(error.message)
    if (!m) console.error('[return.undo]', error.message)
    return { ok: false, error: m ? m[1] : 'return_undo_failed' }
  }
  revalidatePath(`/pos/sales/${ret.sale_id}`)
  revalidatePath('/sessions')
  const { data: lay } = await ctx.supabase.from('layaways').select('id').eq('sale_id', ret.sale_id).maybeSingle()
  if (lay) revalidatePath(`/pos/layaways/${lay.id}`)
  // Store credit taken back shows on the customer's page.
  revalidatePath('/customers/[id]', 'page')
  return { ok: true }
}
