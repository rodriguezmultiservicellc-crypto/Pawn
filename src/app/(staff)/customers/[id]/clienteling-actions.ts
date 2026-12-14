'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { clientelingOn, saveCustomerPreferences } from '@/lib/clienteling/server'
import {
  cleanDate,
  cleanPreferences,
  mayChangeSalesperson,
  salespersonHow,
  type DateError,
  type PreferencesError,
  type PreferencesInput,
} from '@/lib/clienteling/model'

/**
 * The Sales CRM tab of the customer page (patches/0241). Every action:
 * 'clienteling.use' first, then the store's switch, then the customer is in
 * this store, then the write (service role: the tables have no policy).
 */

export type CrmError = 'off' | 'not_found' | 'not_allowed' | 'not_staff' | 'failed'
type Result<E extends string = never> = { ok: true } | { ok: false; error: CrmError | E }

async function scope(customerId: string) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const tenantId = ctx.tenantId
  const { userId, permissions } = await requirePermission(tenantId, 'clienteling.use')
  if (!z.uuid().safeParse(customerId).success) return { ok: false as const, error: 'not_found' as const }
  if (!(await clientelingOn(tenantId))) return { ok: false as const, error: 'off' as const }
  const admin = createAdminClient()
  const { data: customer, error } = await admin
    .from('customers')
    .select('id, salesperson_id')
    .eq('id', customerId)
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .maybeSingle()
  if (error) return { ok: false as const, error: 'failed' as const }
  if (!customer) return { ok: false as const, error: 'not_found' as const }
  return { ok: true as const, tenantId, userId, admin, customer, canManage: permissions.has('clienteling.manage') }
}

/**
 * Change who the customer belongs to. `toUserId` null = nobody.
 * Taking an unassigned customer or giving away your own: 'clienteling.use'.
 * Changing someone else's: 'clienteling.manage'.
 */
export async function setSalespersonAction(input: {
  customerId: string
  toUserId: string | null
  reason?: string
}): Promise<Result> {
  const s = await scope(input.customerId)
  if (!s.ok) return s
  const to = input.toUserId
  if (to !== null && !z.uuid().safeParse(to).success) return { ok: false, error: 'not_staff' }
  const reason = String(input.reason ?? '').trim().slice(0, 300)
  const current = s.customer.salesperson_id
  if (!mayChangeSalesperson({ current, userId: s.userId, canManage: s.canManage })) {
    return { ok: false, error: 'not_allowed' }
  }
  // Giving a customer nobody has to SOMEONE ELSE is a manager's call too.
  if (current === null && to !== null && to !== s.userId && !s.canManage) {
    return { ok: false, error: 'not_allowed' }
  }

  const { data: eventId, error } = await s.admin.rpc('customer_salesperson_set', {
    p_tenant: s.tenantId,
    p_customer: s.customer.id,
    p_to: to as unknown as string,
    p_how: salespersonHow({ current, to, userId: s.userId }),
    p_by: s.userId,
    p_reason: (reason || null) as unknown as string,
    // A customer nobody had when this page loaded: the database assigns only
    // if that is still true, so two people taking the same customer at once
    // cannot overwrite each other.
    p_only_if_unassigned: current === null,
  })
  if (error) {
    if (error.message.includes('salesperson_not_staff')) return { ok: false, error: 'not_staff' }
    if (error.message.includes('customer_not_found')) return { ok: false, error: 'not_found' }
    if (error.message.includes('clienteling_off')) return { ok: false, error: 'off' }
    console.error('[clienteling] set salesperson', error.message)
    return { ok: false, error: 'failed' }
  }
  // No history row = nothing changed: the same person again, or someone else
  // took the unassigned customer first. No audit row for a change that did
  // not happen.
  if (!eventId) {
    revalidatePath(`/customers/${s.customer.id}`)
    return current === null && to !== null ? { ok: false, error: 'not_allowed' } : { ok: true }
  }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'update',
    tableName: 'customers',
    recordId: s.customer.id,
    changes: { salesperson_from: current, salesperson_to: to, reason: reason || null },
  })
  revalidatePath(`/customers/${s.customer.id}`)
  return { ok: true }
}

export async function savePreferencesAction(input: {
  customerId: string
  values: PreferencesInput
}): Promise<Result<PreferencesError>> {
  const s = await scope(input.customerId)
  if (!s.ok) return s
  const clean = cleanPreferences(input.values)
  if (!clean.ok) return clean
  const saved = await saveCustomerPreferences({ tenantId: s.tenantId, customerId: s.customer.id, userId: s.userId, value: clean.value })
  if (!saved.ok) return { ok: false, error: 'failed' }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'update',
    tableName: 'customer_preferences',
    recordId: s.customer.id,
    changes: { ...clean.value },
  })
  revalidatePath(`/customers/${s.customer.id}`)
  return { ok: true }
}

export async function addDateAction(input: {
  customerId: string
  kind: string
  label: string
  month: string
  day: string
  year: string
}): Promise<Result<DateError>> {
  const s = await scope(input.customerId)
  if (!s.ok) return s
  const clean = cleanDate(input)
  if (!clean.ok) return clean
  const { data, error } = await s.admin
    .from('customer_dates')
    .insert({ tenant_id: s.tenantId, customer_id: s.customer.id, ...clean.value, created_by: s.userId })
    .select('id')
    .single()
  if (error || !data) {
    console.error('[clienteling] add date', error?.message)
    return { ok: false, error: 'failed' }
  }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'create',
    tableName: 'customer_dates',
    recordId: data.id,
    changes: { customer_id: s.customer.id, ...clean.value },
  })
  revalidatePath(`/customers/${s.customer.id}`)
  return { ok: true }
}

export async function removeDateAction(input: { customerId: string; dateId: string }): Promise<Result> {
  const s = await scope(input.customerId)
  if (!s.ok) return s
  if (!z.uuid().safeParse(input.dateId).success) return { ok: false, error: 'not_found' }
  const { data, error } = await s.admin
    .from('customer_dates')
    .update({ deleted_at: new Date().toISOString(), deleted_by: s.userId })
    .eq('id', input.dateId)
    .eq('tenant_id', s.tenantId)
    .eq('customer_id', s.customer.id)
    .is('deleted_at', null)
    .select('id')
  if (error) {
    console.error('[clienteling] remove date', error.message)
    return { ok: false, error: 'failed' }
  }
  if (!data || data.length === 0) return { ok: false, error: 'not_found' }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'soft_delete',
    tableName: 'customer_dates',
    recordId: input.dateId,
    changes: { customer_id: s.customer.id },
  })
  revalidatePath(`/customers/${s.customer.id}`)
  return { ok: true }
}
