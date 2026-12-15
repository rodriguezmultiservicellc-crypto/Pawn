'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { clientelingOn, loadStaffOptions } from '@/lib/clienteling/server'
import { shopToday } from '@/lib/clienteling/followups-server'
import {
  cleanFollowup,
  followupRefusal,
  mayAssignFollowupTo,
  snoozeDate,
  type FollowupError,
} from '@/lib/clienteling/followups'

/**
 * Follow-ups of the Sales CRM (patches/0243; CLAUDE.md rule 68). Every
 * action: 'clienteling.use' first, then the store's switch, then the record
 * is in this store, then the write (service role: the table has no policy).
 *
 * Done, not needed, snooze and assign each take `expectedAssignedTo`: who had
 * the follow-up on the page the person pressed the button on. The action
 * reads the row and refuses — 'closed' when it is finished, 'taken' when it
 * is no longer that person's, and only then 'not_allowed' — before it writes.
 * The write is a CONDITIONAL update (still open, still assigned to whom the
 * action just read, which is whom the page showed); one that lands on no row
 * answers 'closed' or 'taken' too. So two people acting at once never
 * overwrite each other, and a stale page never acts on a follow-up that
 * changed hands.
 */

export type FollowupActionError =
  | 'off'
  | 'not_found'
  | 'not_allowed'
  | 'not_staff'
  | 'taken'
  | 'closed'
  | 'bad_snooze'
  | 'outcome_too_long'
  | 'same_person'
  | 'failed'
type Result<E extends string = never> = { ok: true } | { ok: false; error: FollowupActionError | E }

const uuid = (v: unknown): v is string => typeof v === 'string' && z.uuid().safeParse(v).success

async function scope() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const tenantId = ctx.tenantId
  const { userId, permissions } = await requirePermission(tenantId, 'clienteling.use')
  if (!(await clientelingOn(tenantId))) return { ok: false as const, error: 'off' as const }
  return { ok: true as const, tenantId, userId, admin: createAdminClient(), canManage: permissions.has('clienteling.manage') }
}

/** The people who can hold a follow-up at this store. A failed read throws (the action answers 'failed'). */
async function staffIds(tenantId: string): Promise<Set<string>> {
  return new Set((await loadStaffOptions(tenantId)).map((s) => s.id))
}

function refresh(customerId: string) {
  revalidatePath('/clienteling')
  revalidatePath('/clienteling/team')
  revalidatePath('/dashboard')
  revalidatePath(`/customers/${customerId}`)
}

/**
 * An OPEN follow-up of this store, still whose the page showed
 * (`expectedAssignedTo`), that the person may act on — or why not.
 */
async function actable(
  s: { tenantId: string; userId: string; canManage: boolean; admin: ReturnType<typeof createAdminClient> },
  followupId: string,
  expectedAssignedTo: string | null,
) {
  if (!uuid(followupId)) return { ok: false as const, error: 'not_found' as const }
  if (expectedAssignedTo !== null && !uuid(expectedAssignedTo)) return { ok: false as const, error: 'failed' as const }
  const { data: f, error } = await s.admin
    .from('customer_followups')
    .select('id, customer_id, assigned_to, status, due_on')
    .eq('id', followupId)
    .eq('tenant_id', s.tenantId)
    .maybeSingle()
  if (error) return { ok: false as const, error: 'failed' as const }
  if (!f) return { ok: false as const, error: 'not_found' as const }
  let activeStaff: Set<string>
  try {
    activeStaff = await staffIds(s.tenantId)
  } catch {
    return { ok: false as const, error: 'failed' as const }
  }
  const refused = followupRefusal({
    status: f.status,
    assignedTo: f.assigned_to,
    expectedAssignedTo,
    userId: s.userId,
    canManage: s.canManage,
    activeStaff,
  })
  if (refused) return { ok: false as const, error: refused }
  return { ok: true as const, f, activeStaff }
}

/**
 * A conditional update changed no row: somebody else got there first. Says
 * which — it was finished ('closed') or it changed hands ('taken').
 */
async function lostTo(s: { tenantId: string; admin: ReturnType<typeof createAdminClient> }, followupId: string): Promise<'closed' | 'taken'> {
  const { data } = await s.admin
    .from('customer_followups')
    .select('status')
    .eq('id', followupId)
    .eq('tenant_id', s.tenantId)
    .maybeSingle()
  return data && data.status === 'open' ? 'taken' : 'closed'
}

export async function addFollowupAction(input: {
  customerId: string
  action: string
  title: string
  note: string
  due_on: string
  due_time: string
  assignTo: string | null
}): Promise<Result<FollowupError>> {
  const s = await scope()
  if (!s.ok) return s
  if (!uuid(input.customerId)) return { ok: false, error: 'not_found' }
  const clean = cleanFollowup(input)
  if (!clean.ok) return clean
  const to = input.assignTo
  if (to !== null && !uuid(to)) return { ok: false, error: 'not_staff' }

  const { data: customer, error: cErr } = await s.admin
    .from('customers')
    .select('id, salesperson_id')
    .eq('id', input.customerId)
    .eq('tenant_id', s.tenantId)
    .is('deleted_at', null)
    .maybeSingle()
  if (cErr) return { ok: false, error: 'failed' }
  if (!customer) return { ok: false, error: 'not_found' }
  if (!mayAssignFollowupTo({ to, userId: s.userId, customerSalesperson: customer.salesperson_id, canManage: s.canManage })) {
    return { ok: false, error: 'not_allowed' }
  }
  if (to !== null && to !== s.userId) {
    try {
      if (!(await staffIds(s.tenantId)).has(to)) return { ok: false, error: 'not_staff' }
    } catch {
      return { ok: false, error: 'failed' }
    }
  }

  const { data, error } = await s.admin
    .from('customer_followups')
    .insert({
      tenant_id: s.tenantId,
      customer_id: customer.id,
      ...clean.value,
      first_due_on: clean.value.due_on,
      assigned_to: to,
      created_by: s.userId,
    })
    .select('id')
    .single()
  if (error || !data) {
    console.error('[clienteling] add follow-up', error?.message)
    return { ok: false, error: 'failed' }
  }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'create',
    tableName: 'customer_followups',
    recordId: data.id,
    changes: { customer_id: customer.id, ...clean.value, assigned_to: to },
  })
  refresh(customer.id)
  return { ok: true }
}

/** Done, or not needed. Either way it leaves every list. */
export async function closeFollowupAction(input: {
  followupId: string
  /** Who had it on the page (null = nobody). */
  expectedAssignedTo: string | null
  status: 'done' | 'dismissed'
  outcome: string
}): Promise<Result> {
  const s = await scope()
  if (!s.ok) return s
  if (input.status !== 'done' && input.status !== 'dismissed') return { ok: false, error: 'failed' }
  const outcome = String(input.outcome ?? '').trim()
  if (outcome.length > 300) return { ok: false, error: 'outcome_too_long' }
  const a = await actable(s, input.followupId, input.expectedAssignedTo)
  if (!a.ok) return a

  let q = s.admin
    .from('customer_followups')
    .update({ status: input.status, closed_at: new Date().toISOString(), closed_by: s.userId, outcome: outcome || null })
    .eq('id', a.f.id)
    .eq('tenant_id', s.tenantId)
    .eq('status', 'open')
  q = a.f.assigned_to === null ? q.is('assigned_to', null) : q.eq('assigned_to', a.f.assigned_to)
  const { data, error } = await q.select('id')
  if (error) {
    console.error('[clienteling] close follow-up', error.message)
    return { ok: false, error: 'failed' }
  }
  if (!data || data.length === 0) return { ok: false, error: await lostTo(s, a.f.id) }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'update',
    tableName: 'customer_followups',
    recordId: a.f.id,
    changes: { status: input.status, outcome: outcome || null },
  })
  refresh(a.f.customer_id)
  return { ok: true }
}

/** `to` = 'tomorrow' | 'three_days' | 'next_week' | a YYYY-MM-DD day after the shop's today. */
export async function snoozeFollowupAction(input: {
  followupId: string
  /** Who had it on the page (null = nobody). */
  expectedAssignedTo: string | null
  to: string
}): Promise<Result> {
  const s = await scope()
  if (!s.ok) return s
  const a = await actable(s, input.followupId, input.expectedAssignedTo)
  if (!a.ok) return a
  let today: string
  try {
    today = await shopToday(s.tenantId)
  } catch {
    return { ok: false, error: 'failed' }
  }
  const due = snoozeDate(today, String(input.to ?? ''))
  if (!due || due > '2100-12-31') return { ok: false, error: 'bad_snooze' }

  let q = s.admin
    .from('customer_followups')
    .update({ due_on: due })
    .eq('id', a.f.id)
    .eq('tenant_id', s.tenantId)
    .eq('status', 'open')
  q = a.f.assigned_to === null ? q.is('assigned_to', null) : q.eq('assigned_to', a.f.assigned_to)
  const { data, error } = await q.select('id')
  if (error) {
    console.error('[clienteling] snooze follow-up', error.message)
    return { ok: false, error: 'failed' }
  }
  if (!data || data.length === 0) return { ok: false, error: await lostTo(s, a.f.id) }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'update',
    tableName: 'customer_followups',
    recordId: a.f.id,
    changes: { due_on_from: a.f.due_on, due_on_to: due },
  })
  refresh(a.f.customer_id)
  return { ok: true }
}

/**
 * Give a follow-up to a person (or to nobody). Taking one for yourself needs
 * only that it is unassigned; giving it to someone else needs
 * 'clienteling.manage'. The update matches the assignee the page showed.
 */
export async function assignFollowupAction(input: {
  followupId: string
  /** Who had it on the page (null = nobody). */
  expectedAssignedTo: string | null
  toUserId: string | null
}): Promise<Result> {
  const s = await scope()
  if (!s.ok) return s
  const to = input.toUserId
  if (to !== null && !uuid(to)) return { ok: false, error: 'not_staff' }
  const a = await actable(s, input.followupId, input.expectedAssignedTo)
  if (!a.ok) return a
  if (to !== s.userId && !s.canManage) return { ok: false, error: 'not_allowed' }
  if (to !== null && to !== s.userId && !a.activeStaff.has(to)) return { ok: false, error: 'not_staff' }
  if (to === a.f.assigned_to) return { ok: true }

  let q = s.admin
    .from('customer_followups')
    .update({ assigned_to: to })
    .eq('id', a.f.id)
    .eq('tenant_id', s.tenantId)
    .eq('status', 'open')
  q = a.f.assigned_to === null ? q.is('assigned_to', null) : q.eq('assigned_to', a.f.assigned_to)
  const { data, error } = await q.select('id')
  if (error) {
    console.error('[clienteling] assign follow-up', error.message)
    return { ok: false, error: 'failed' }
  }
  if (!data || data.length === 0) return { ok: false, error: await lostTo(s, a.f.id) }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'update',
    tableName: 'customer_followups',
    recordId: a.f.id,
    changes: { assigned_from: a.f.assigned_to, assigned_to: to },
  })
  refresh(a.f.customer_id)
  return { ok: true }
}

/**
 * Everything of one person to another (or to nobody): their customers, with
 * those customers' follow-ups, then their other open follow-ups. Manager only.
 * The database works 500 customers a call; this asks again until none is left.
 */
export async function bulkReassignAction(input: {
  fromUserId: string
  toUserId: string | null
  reason: string
}): Promise<{ ok: true; moved: number } | { ok: false; error: FollowupActionError }> {
  const s = await scope()
  if (!s.ok) return s
  if (!s.canManage) return { ok: false, error: 'not_allowed' }
  if (!uuid(input.fromUserId)) return { ok: false, error: 'not_found' }
  const to = input.toUserId
  if (to !== null && !uuid(to)) return { ok: false, error: 'not_staff' }
  if (to === input.fromUserId) return { ok: false, error: 'same_person' }
  const reason = String(input.reason ?? '').trim().slice(0, 300)
  if (to !== null) {
    try {
      if (!(await staffIds(s.tenantId)).has(to)) return { ok: false, error: 'not_staff' }
    } catch {
      return { ok: false, error: 'failed' }
    }
  }

  let moved = 0
  let stopped: FollowupActionError | null = null
  // 60 rounds of 500 customers a press: a larger book is finished by pressing again.
  for (let round = 0; round < 60; round++) {
    const { data, error } = await s.admin.rpc('customer_salesperson_bulk', {
      p_tenant: s.tenantId,
      p_from: input.fromUserId,
      p_to: to as unknown as string,
      p_by: s.userId,
      p_reason: (reason || null) as unknown as string,
      p_limit: 500,
    })
    if (error) {
      if (error.message.includes('salesperson_not_staff')) stopped = 'not_staff'
      else if (error.message.includes('clienteling_off')) stopped = 'off'
      else {
        console.error('[clienteling] bulk reassign', error.message)
        stopped = 'failed'
      }
      break
    }
    const n = Number(data ?? 0)
    moved += n
    if (n === 0) break
  }
  // Nothing moved before it failed: nothing to record.
  if (stopped && moved === 0) return { ok: false, error: stopped }
  // A round that failed after others worked: what DID move is still recorded.
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'update',
    tableName: 'customers',
    recordId: input.fromUserId,
    changes: {
      bulk_reassign_from: input.fromUserId,
      bulk_reassign_to: to,
      customers_moved: moved,
      reason: reason || null,
      ...(stopped ? { stopped_early: stopped } : {}),
    },
  })
  revalidatePath('/clienteling')
  revalidatePath('/clienteling/team')
  revalidatePath('/dashboard')
  if (stopped) return { ok: false, error: stopped }
  return { ok: true, moved }
}
