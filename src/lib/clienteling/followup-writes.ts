import 'server-only'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import type { PermissionKey } from '@/lib/permissions/catalog'
import { clientelingOn, loadStaffOptions } from './server'
import { followupRefusal } from './followups'

/**
 * What every Sales CRM server action starts with, and how a follow-up is
 * checked and closed (patches/0243; CLAUDE.md rule 68). Shared by the
 * follow-up actions (src/app/(staff)/clienteling/actions.ts) and the contact
 * actions (contact-actions.ts), so "mark the follow-up done" is ONE piece of
 * code whoever asks.
 */

export const isUuid = (v: unknown): v is string => typeof v === 'string' && z.uuid().safeParse(v).success

type Admin = ReturnType<typeof createAdminClient>

export type ClientelingScope = {
  ok: true
  tenantId: string
  userId: string
  /** Service role: the Sales CRM's tables have no policy. Use ONLY after this scope answered ok. */
  admin: Admin
  /** The person's own sign-in (RLS as on the screens). */
  supabase: Awaited<ReturnType<typeof requirePermission>>['supabase']
  /** 'clienteling.manage' */
  canManage: boolean
  can: (key: PermissionKey) => boolean
}

/** 'clienteling.use' first, then the store's switch. */
export async function clientelingScope(): Promise<ClientelingScope | { ok: false; error: 'off' }> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const tenantId = ctx.tenantId
  const { userId, permissions, supabase } = await requirePermission(tenantId, 'clienteling.use')
  if (!(await clientelingOn(tenantId))) return { ok: false, error: 'off' }
  return {
    ok: true,
    tenantId,
    userId,
    admin: createAdminClient(),
    supabase,
    canManage: permissions.has('clienteling.manage'),
    can: (key) => permissions.has(key),
  }
}

/** The people who can hold a follow-up at this store. A failed read throws (the action answers 'failed'). */
export async function staffIds(tenantId: string): Promise<Set<string>> {
  return new Set((await loadStaffOptions(tenantId)).map((s) => s.id))
}

type Who = Pick<ClientelingScope, 'tenantId' | 'userId' | 'canManage' | 'admin'>

/**
 * An OPEN follow-up of this store, still whose the page showed
 * (`expectedAssignedTo`), that the person may act on — or why not.
 */
export async function actableFollowup(s: Who, followupId: string, expectedAssignedTo: string | null) {
  if (!isUuid(followupId)) return { ok: false as const, error: 'not_found' as const }
  if (expectedAssignedTo !== null && !isUuid(expectedAssignedTo)) return { ok: false as const, error: 'failed' as const }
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
export async function lostTo(s: Pick<ClientelingScope, 'tenantId' | 'admin'>, followupId: string): Promise<'closed' | 'taken'> {
  const { data } = await s.admin
    .from('customer_followups')
    .select('status')
    .eq('id', followupId)
    .eq('tenant_id', s.tenantId)
    .maybeSingle()
  return data && data.status === 'open' ? 'taken' : 'closed'
}

/**
 * Done, or not needed: a CONDITIONAL update — still open, still assigned to
 * whom `actableFollowup` just read. One that lands on no row answers
 * 'closed' or 'taken', never ok. Audited.
 */
export async function closeOpenFollowup(
  s: Pick<ClientelingScope, 'tenantId' | 'userId' | 'admin'>,
  f: { id: string; assigned_to: string | null },
  status: 'done' | 'dismissed',
  outcome: string | null,
): Promise<{ ok: true } | { ok: false; error: 'failed' | 'closed' | 'taken' }> {
  let q = s.admin
    .from('customer_followups')
    .update({ status, closed_at: new Date().toISOString(), closed_by: s.userId, outcome })
    .eq('id', f.id)
    .eq('tenant_id', s.tenantId)
    .eq('status', 'open')
  q = f.assigned_to === null ? q.is('assigned_to', null) : q.eq('assigned_to', f.assigned_to)
  const { data, error } = await q.select('id')
  if (error) {
    console.error('[clienteling] close follow-up', error.message)
    return { ok: false, error: 'failed' }
  }
  if (!data || data.length === 0) return { ok: false, error: await lostTo(s, f.id) }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'update',
    tableName: 'customer_followups',
    recordId: f.id,
    changes: { status, outcome },
  })
  return { ok: true }
}
