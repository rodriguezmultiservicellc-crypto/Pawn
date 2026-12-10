'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission, requireStaff } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { CHAIN_FLAG_REASON_MAX, customerMatchKeys, flagIdentityOf, flagMatches } from '@/lib/customers/chain-flags'
import { chainOf, FLAG_COLS, type FlagRow } from '@/lib/customers/chain-flags-server'

/**
 * Chain warnings (patches/0224; Eddy, 2026-12-10).
 *   file / ask for a review ... 'customers.chain_flag' (manager by default)
 *   mark as seen ............. any staff member
 *   approve / reject / revoke /
 *   decide a review .......... the chain's chain_admin (their role at this
 *                              store) or the superadmin — a chain power, not
 *                              a key (like the owner powers, rule 56)
 * Guard first, service role second (rule 10).
 */

const UUID = /^[0-9a-f-]{36}$/i
const NOTES_MAX = 1000

export type ChainFlagError =
  | 'validation_failed'
  | 'not_found'
  | 'not_in_chain'
  | 'no_identity'
  | 'already_flagged'
  | 'not_allowed'
  | 'wrong_status'
  | 'already_requested'
  | 'generic'

type Result = { ok: true } | { ok: false; error: ChainFlagError }

async function shopCtx() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  return { ctx, tenantId: ctx.tenantId }
}

/** May the signed-in person decide this chain's warnings? */
async function isChainReviewer(): Promise<{ ok: boolean; chainId: string | null }> {
  const { ctx, tenantId } = await shopCtx()
  const chainId = await chainOf(tenantId)
  if (!chainId) return { ok: false, chainId: null }
  return { ok: ctx.globalRole === 'superadmin' || ctx.tenantRole === 'chain_admin', chainId }
}

async function flagInChain(flagId: string, chainId: string): Promise<FlagRow | null> {
  const { data, error } = await createAdminClient()
    .from('chain_customer_flags')
    .select(FLAG_COLS)
    .eq('id', flagId)
    .eq('chain_id', chainId)
    .maybeSingle()
  if (error) throw new Error(`chain_flag_read: ${error.message}`)
  return (data as FlagRow | null) ?? null
}

/** A store warns the other stores of its chain about one of its customers. */
export async function fileChainFlagAction(input: { customerId: string; reason: string }): Promise<Result> {
  const reason = String(input.reason ?? '').trim()
  if (!UUID.test(String(input.customerId)) || reason.length < 1 || reason.length > CHAIN_FLAG_REASON_MAX) {
    return { ok: false, error: 'validation_failed' }
  }
  const { tenantId } = await shopCtx()
  const { userId } = await requirePermission(tenantId, 'customers.chain_flag')
  const chainId = await chainOf(tenantId)
  if (!chainId) return { ok: false, error: 'not_in_chain' }

  const admin = createAdminClient()
  const { data: c } = await admin
    .from('customers')
    .select('id, first_name, last_name, date_of_birth, id_number, phone, email')
    .eq('tenant_id', tenantId)
    .eq('id', input.customerId)
    .is('deleted_at', null)
    .maybeSingle()
  if (!c) return { ok: false, error: 'not_found' }
  const identity = flagIdentityOf(c)
  if (!identity.id_number && !identity.phone && !identity.email) return { ok: false, error: 'no_identity' }

  const { count } = await admin
    .from('chain_customer_flags')
    .select('id', { count: 'exact', head: true })
    .eq('chain_id', chainId)
    .eq('source_customer_id', c.id)
    .in('status', ['pending', 'approved'])
  if ((count ?? 0) > 0) return { ok: false, error: 'already_flagged' }

  const { data, error } = await admin
    .from('chain_customer_flags')
    .insert({
      chain_id: chainId,
      source_tenant_id: tenantId,
      source_customer_id: c.id,
      flagged_by: userId,
      reason,
      full_name: `${c.first_name} ${c.last_name}`.trim().slice(0, 200),
      date_of_birth: c.date_of_birth,
      ...identity,
    })
    .select('id')
    .single()
  if (error || !data) {
    console.error('[chain-flags] file', error?.message)
    return { ok: false, error: 'generic' }
  }
  await logAudit({
    tenantId,
    userId,
    action: 'chain_flag_file',
    tableName: 'chain_customer_flags',
    recordId: data.id,
    changes: { customer_id: c.id, chain_id: chainId, reason },
  })
  revalidatePath(`/customers/${c.id}`)
  revalidatePath('/customers/chain-warnings')
  return { ok: true }
}

/** The chain's chain_admin approves (the warning goes out) or rejects a pending one. */
export async function reviewChainFlagAction(input: {
  flagId: string
  approve: boolean
  notes: string
}): Promise<Result> {
  const notes = String(input.notes ?? '').trim()
  if (!UUID.test(String(input.flagId)) || notes.length > NOTES_MAX) return { ok: false, error: 'validation_failed' }
  const { ctx, tenantId } = await shopCtx()
  await requireStaff(tenantId)
  const r = await isChainReviewer()
  if (!r.ok || !r.chainId) return { ok: false, error: 'not_allowed' }
  const flag = await flagInChain(input.flagId, r.chainId)
  if (!flag) return { ok: false, error: 'not_found' }
  if (flag.status !== 'pending') return { ok: false, error: 'wrong_status' }
  const status = input.approve ? 'approved' : 'rejected'
  const { error } = await createAdminClient()
    .from('chain_customer_flags')
    .update({ status, reviewed_by: ctx.userId, reviewed_at: new Date().toISOString(), review_notes: notes || null })
    .eq('id', flag.id)
    .eq('status', 'pending')
  if (error) {
    console.error('[chain-flags] review', error.message)
    return { ok: false, error: 'generic' }
  }
  await logAudit({
    tenantId,
    userId: ctx.userId,
    action: 'chain_flag_review',
    tableName: 'chain_customer_flags',
    recordId: flag.id,
    changes: { status, notes: notes || null, source_tenant_id: flag.source_tenant_id },
  })
  revalidatePath('/customers/chain-warnings')
  return { ok: true }
}

async function revoke(flagId: string, chainId: string, userId: string, notes: string): Promise<boolean> {
  const { error } = await createAdminClient()
    .from('chain_customer_flags')
    .update({ status: 'revoked', revoked_by: userId, revoked_at: new Date().toISOString(), revoke_notes: notes || null })
    .eq('id', flagId)
    .eq('chain_id', chainId)
    .eq('status', 'approved')
  if (error) console.error('[chain-flags] revoke', error.message)
  return !error
}

/** Take an approved warning back (it stops blocking everywhere). */
export async function revokeChainFlagAction(input: { flagId: string; notes: string }): Promise<Result> {
  const notes = String(input.notes ?? '').trim()
  if (!UUID.test(String(input.flagId)) || notes.length > NOTES_MAX) return { ok: false, error: 'validation_failed' }
  const { ctx, tenantId } = await shopCtx()
  await requireStaff(tenantId)
  const r = await isChainReviewer()
  if (!r.ok || !r.chainId) return { ok: false, error: 'not_allowed' }
  const flag = await flagInChain(input.flagId, r.chainId)
  if (!flag) return { ok: false, error: 'not_found' }
  if (flag.status !== 'approved') return { ok: false, error: 'wrong_status' }
  if (!(await revoke(flag.id, r.chainId, ctx.userId, notes))) return { ok: false, error: 'generic' }
  await logAudit({
    tenantId,
    userId: ctx.userId,
    action: 'chain_flag_revoke',
    tableName: 'chain_customer_flags',
    recordId: flag.id,
    changes: { notes: notes || null },
  })
  revalidatePath('/customers/chain-warnings')
  return { ok: true }
}

/** Load an approved flag of this store's chain that matches this store's customer. */
async function matchingApproved(tenantId: string, flagId: string, customerId: string) {
  const chainId = await chainOf(tenantId)
  if (!chainId) return null
  const flag = await flagInChain(flagId, chainId)
  if (!flag || flag.status !== 'approved') return null
  const { data: c } = await createAdminClient()
    .from('customers')
    .select('id_number, phone, phone_alt, email')
    .eq('tenant_id', tenantId)
    .eq('id', customerId)
    .maybeSingle()
  if (!c || !flagMatches(flag, customerMatchKeys(c))) return null
  return flag
}

/** This store saw the warning on this customer. */
export async function acknowledgeChainFlagAction(input: { flagId: string; customerId: string }): Promise<Result> {
  if (!UUID.test(String(input.flagId)) || !UUID.test(String(input.customerId))) {
    return { ok: false, error: 'validation_failed' }
  }
  const { ctx, tenantId } = await shopCtx()
  await requireStaff(tenantId)
  const flag = await matchingApproved(tenantId, input.flagId, input.customerId)
  if (!flag) return { ok: false, error: 'not_found' }
  const { error } = await createAdminClient()
    .from('chain_customer_flag_acks')
    .upsert(
      { flag_id: flag.id, tenant_id: tenantId, customer_id: input.customerId, acknowledged_by: ctx.userId },
      { onConflict: 'flag_id,tenant_id,customer_id', ignoreDuplicates: true },
    )
  if (error) {
    console.error('[chain-flags] ack', error.message)
    return { ok: false, error: 'generic' }
  }
  await logAudit({
    tenantId,
    userId: ctx.userId,
    action: 'chain_flag_ack',
    tableName: 'chain_customer_flag_acks',
    recordId: flag.id,
    changes: { customer_id: input.customerId },
  })
  revalidatePath(`/customers/${input.customerId}`)
  return { ok: true }
}

/** A store asks the chain to look at an approved warning again. */
export async function requestChainFlagReviewAction(input: {
  flagId: string
  customerId: string
  notes: string
}): Promise<Result> {
  const notes = String(input.notes ?? '').trim()
  if (!UUID.test(String(input.flagId)) || !UUID.test(String(input.customerId)) || notes.length < 1 || notes.length > NOTES_MAX) {
    return { ok: false, error: 'validation_failed' }
  }
  const { tenantId } = await shopCtx()
  const { userId } = await requirePermission(tenantId, 'customers.chain_flag')
  const flag = await matchingApproved(tenantId, input.flagId, input.customerId)
  if (!flag) return { ok: false, error: 'not_found' }
  const { data, error } = await createAdminClient()
    .from('chain_customer_flag_reviews')
    .insert({ flag_id: flag.id, requesting_tenant_id: tenantId, requested_by: userId, notes })
    .select('id')
    .single()
  if (error || !data) {
    if (error?.code === '23505') return { ok: false, error: 'already_requested' }
    console.error('[chain-flags] review request', error?.message)
    return { ok: false, error: 'generic' }
  }
  await logAudit({
    tenantId,
    userId,
    action: 'chain_flag_review_request',
    tableName: 'chain_customer_flag_reviews',
    recordId: data.id,
    changes: { flag_id: flag.id, notes },
  })
  revalidatePath(`/customers/${input.customerId}`)
  revalidatePath('/customers/chain-warnings')
  return { ok: true }
}

/** The chain decides a review request: accepted = the warning is revoked. */
export async function decideChainFlagReviewAction(input: {
  reviewId: string
  accept: boolean
  notes: string
}): Promise<Result> {
  const notes = String(input.notes ?? '').trim()
  if (!UUID.test(String(input.reviewId)) || notes.length > NOTES_MAX) return { ok: false, error: 'validation_failed' }
  const { ctx, tenantId } = await shopCtx()
  await requireStaff(tenantId)
  const r = await isChainReviewer()
  if (!r.ok || !r.chainId) return { ok: false, error: 'not_allowed' }
  const admin = createAdminClient()
  const { data: review } = await admin
    .from('chain_customer_flag_reviews')
    .select('id, flag_id, status')
    .eq('id', input.reviewId)
    .maybeSingle()
  if (!review) return { ok: false, error: 'not_found' }
  const flag = await flagInChain(review.flag_id, r.chainId)
  if (!flag) return { ok: false, error: 'not_found' }
  if (review.status !== 'pending') return { ok: false, error: 'wrong_status' }

  if (input.accept && flag.status === 'approved') {
    if (!(await revoke(flag.id, r.chainId, ctx.userId, notes))) return { ok: false, error: 'generic' }
  }
  const { error } = await admin
    .from('chain_customer_flag_reviews')
    .update({
      status: input.accept ? 'accepted' : 'rejected',
      reviewed_by: ctx.userId,
      reviewed_at: new Date().toISOString(),
      review_notes: notes || null,
    })
    .eq('id', review.id)
    .eq('status', 'pending')
  if (error) {
    console.error('[chain-flags] decide review', error.message)
    return { ok: false, error: 'generic' }
  }
  await logAudit({
    tenantId,
    userId: ctx.userId,
    action: 'chain_flag_review_decide',
    tableName: 'chain_customer_flag_reviews',
    recordId: review.id,
    changes: { flag_id: flag.id, accepted: input.accept, notes: notes || null },
  })
  revalidatePath('/customers/chain-warnings')
  return { ok: true }
}
