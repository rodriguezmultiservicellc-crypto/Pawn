'use server'

import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { hasPermission, requireStaff } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { permissionsAt } from '@/lib/permissions/server'
import { matchPin } from '@/lib/auth/staff-logins-server'
import { logAudit } from '@/lib/audit'
import { CARD_ID_KINDS, CARD_ID_REASON_MAX, type CardIdKind } from '@/lib/pos/card-id'
import { loadCardIdLimits } from '@/lib/pos/card-id-server'

/**
 * The manager override of the card ID limit (patches/0284). Permission
 * 'pos.card_id_override' (managers by default): the person signed in, or
 * someone who holds it typing their counter PIN on the clerk's screen (like
 * customer alerts). It writes ONE override row the payment's own action takes
 * (cardIdGate): the clerk who asked, this kind, this customer (or none), up to
 * this amount, within 30 minutes, once. Guard first, service role second.
 */

const UUID = /^[0-9a-f-]{36}$/i

export type CardIdOverrideInfo = { canOverride: boolean; pinApproval: boolean }

/** What the notice may offer this person. */
export async function cardIdOverrideInfoAction(): Promise<CardIdOverrideInfo> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  await requireStaff(ctx.tenantId)
  const { data } = await createAdminClient()
    .from('settings')
    .select('counter_pin_enabled')
    .eq('tenant_id', ctx.tenantId)
    .maybeSingle()
  return {
    canOverride: await hasPermission(ctx.tenantId, 'pos.card_id_override'),
    pinApproval: data?.counter_pin_enabled === true,
  }
}

export type CardIdOverrideResult =
  | { ok: true; approvedBy: string | null }
  | { ok: false; error: 'validation_failed' | 'not_needed' | 'not_found' | 'not_allowed' | 'pin_wrong' | 'pin_locked' | 'pin_off' | 'reason_required' | 'generic' }

export async function overrideCardIdAction(input: {
  kind: string
  cents: number
  customerId: string | null
  reason: string
  pin?: string
}): Promise<CardIdOverrideResult> {
  const reason = String(input.reason ?? '').trim()
  const kind = input.kind as CardIdKind
  const cents = Number(input.cents)
  const customerId = input.customerId && UUID.test(input.customerId) ? input.customerId : null
  if (!(CARD_ID_KINDS as ReadonlyArray<string>).includes(kind) || !Number.isInteger(cents) || cents <= 0 || reason.length > CARD_ID_REASON_MAX) {
    return { ok: false, error: 'validation_failed' }
  }
  if (input.customerId && !customerId) return { ok: false, error: 'validation_failed' }
  // A chargeback answer needs a reason the store can show.
  if (reason.length < 3) return { ok: false, error: 'reason_required' }

  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const tenantId = ctx.tenantId
  await requireStaff(tenantId)
  const admin = createAdminClient()

  const limits = await loadCardIdLimits(tenantId)
  if (limits.idCents == null || cents < limits.idCents) return { ok: false, error: 'not_needed' }
  if (customerId) {
    const { data } = await admin.from('customers').select('id').eq('tenant_id', tenantId).eq('id', customerId).is('deleted_at', null).maybeSingle()
    if (!data) return { ok: false, error: 'not_found' }
  }

  let approver = ctx.userId
  let via: 'self' | 'pin' = 'self'
  const pin = typeof input.pin === 'string' ? input.pin.trim() : ''
  if (pin) {
    const m = await matchPin(tenantId, pin, ctx.userId)
    if (m.status === 'error') return { ok: false, error: 'generic' }
    if (m.status === 'off') return { ok: false, error: 'pin_off' }
    if (m.status === 'locked') return { ok: false, error: 'pin_locked' }
    if (m.status !== 'ok') return { ok: false, error: 'pin_wrong' }
    const { permissions } = await permissionsAt(admin, m.userId, tenantId)
    if (!permissions.has('pos.card_id_override')) return { ok: false, error: 'not_allowed' }
    approver = m.userId
    via = m.userId === ctx.userId ? 'self' : 'pin'
  } else if (!(await hasPermission(tenantId, 'pos.card_id_override'))) {
    return { ok: false, error: 'not_allowed' }
  }

  const { data, error } = await admin
    .from('card_id_checks')
    .insert({
      tenant_id: tenantId,
      kind,
      card_amount: cents / 100,
      id_limit: limits.idCents / 100,
      details_limit: limits.detailsCents != null ? limits.detailsCents / 100 : null,
      how: 'override',
      customer_id: customerId,
      checked_by: ctx.userId,
      approved_by: approver,
      via,
      reason,
    })
    .select('id')
    .single()
  if (error || !data) {
    console.error('[card-id] override', error?.message)
    return { ok: false, error: 'generic' }
  }
  await logAudit({
    tenantId,
    userId: approver,
    action: 'card_id_override',
    tableName: 'card_id_checks',
    recordId: data.id,
    changes: { kind, card_amount: cents / 100, customer_id: customerId, reason, requested_by: ctx.userId, via },
  })

  let approvedBy: string | null = null
  if (via === 'pin') {
    const { data: p } = await admin.from('profiles').select('full_name, username, email').eq('id', approver).maybeSingle()
    approvedBy = p?.full_name || p?.username || p?.email || null
  }
  return { ok: true, approvedBy }
}
