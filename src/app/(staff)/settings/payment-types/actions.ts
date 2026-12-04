'use server'

/**
 * Settings > Payment types (patches/0196): the shop's own ways of paying —
 * Zelle, Cash App, Venmo, a financing company… — each riding on a base
 * method the drawer already counts. Permission 'settings.payment_types'
 * (owner, chain admin, manager by default). payment_types has RLS on with no
 * policy: written with the service role after the guard. A type is never
 * deleted (payments point at it): it is turned off.
 */

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { cleanPaymentTypeName, isPaymentTypeBase, type PaymentTypeBase } from '@/lib/pos/payment-types'

export type PaymentTypeResult = { ok: true } | { ok: false; error: 'invalid' | 'duplicate' | 'limit' | 'generic' }

const MAX_TYPES = 30

async function editor() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const { userId } = await requirePermission(ctx.tenantId, 'settings.payment_types')
  return { userId, tenantId: ctx.tenantId }
}

function done(): PaymentTypeResult {
  revalidatePath('/settings/payment-types')
  revalidatePath('/pos/sales/new')
  return { ok: true }
}

export type PaymentTypeInput = { name: string; base: PaymentTypeBase; askReference: boolean; isActive: boolean }

function clean(input: PaymentTypeInput) {
  const name = cleanPaymentTypeName(String(input?.name ?? ''))
  if (!name || !isPaymentTypeBase(input?.base)) return null
  return { name, base: input.base, ask_reference: input.askReference === true, is_active: input.isActive !== false }
}

export async function createPaymentTypeAction(input: PaymentTypeInput): Promise<PaymentTypeResult> {
  const { userId, tenantId } = await editor()
  const row = clean(input)
  if (!row) return { ok: false, error: 'invalid' }
  const admin = createAdminClient()
  const { data: existing, error: readErr } = await admin
    .from('payment_types')
    .select('position')
    .eq('tenant_id', tenantId)
    .order('position', { ascending: false })
  if (readErr) return { ok: false, error: 'generic' }
  if ((existing?.length ?? 0) >= MAX_TYPES) return { ok: false, error: 'limit' }
  const { data, error } = await admin
    .from('payment_types')
    .insert({ tenant_id: tenantId, ...row, position: (existing?.[0]?.position ?? 0) + 1, created_by: userId })
    .select('id')
    .maybeSingle()
  if (error || !data) return { ok: false, error: error?.code === '23505' ? 'duplicate' : 'generic' }
  await logAudit({ tenantId, userId, action: 'create', tableName: 'payment_types', recordId: data.id, changes: row })
  return done()
}

export async function updatePaymentTypeAction(id: string, input: PaymentTypeInput): Promise<PaymentTypeResult> {
  const { userId, tenantId } = await editor()
  const row = clean(input)
  if (!row || typeof id !== 'string') return { ok: false, error: 'invalid' }
  const { data, error } = await createAdminClient()
    .from('payment_types')
    .update({ ...row, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('tenant_id', tenantId)
    .select('id')
    .maybeSingle()
  if (error) return { ok: false, error: error.code === '23505' ? 'duplicate' : 'generic' }
  if (!data) return { ok: false, error: 'invalid' }
  await logAudit({ tenantId, userId, action: 'update', tableName: 'payment_types', recordId: id, changes: row })
  return done()
}

/** Move a type one place up or down in the counter's list. */
export async function movePaymentTypeAction(id: string, dir: 'up' | 'down'): Promise<PaymentTypeResult> {
  const { tenantId } = await editor()
  const admin = createAdminClient()
  const { data: rows, error } = await admin
    .from('payment_types')
    .select('id, position')
    .eq('tenant_id', tenantId)
    .order('position', { ascending: true })
    .order('name', { ascending: true })
  if (error || !rows) return { ok: false, error: 'generic' }
  const i = rows.findIndex((r) => r.id === id)
  const j = dir === 'up' ? i - 1 : i + 1
  if (i < 0 || j < 0 || j >= rows.length) return { ok: true }
  const order = rows.map((r) => r.id)
  ;[order[i], order[j]] = [order[j], order[i]]
  for (let k = 0; k < order.length; k++) {
    const { error: upErr } = await admin.from('payment_types').update({ position: k + 1 }).eq('id', order[k]).eq('tenant_id', tenantId)
    if (upErr) return { ok: false, error: 'generic' }
  }
  return done()
}
