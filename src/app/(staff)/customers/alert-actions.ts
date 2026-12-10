'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { getCtx } from '@/lib/supabase/ctx'
import { hasPermission, requirePermission, requireStaff } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { permissionsAt } from '@/lib/permissions/server'
import { matchPin } from '@/lib/auth/staff-logins-server'
import { logAudit } from '@/lib/audit'
import {
  ALERT_BODY_MAX,
  ALERT_OVERRIDE_REASON_MAX,
  alertsFor,
  blockingFor,
  cleanAppliesTo,
  isAlertKind,
  isBlocked,
  type AlertKind,
  type CustomerAlert,
} from '@/lib/customers/alerts'
import { loadCustomerAlerts } from '@/lib/customers/alerts-server'

/**
 * Customer alerts (patches/0222; Eddy, 2026-12-10).
 *   add ........ 'customers.alerts' (manager + clerk + tech by default)
 *   remove ..... 'customers.alerts_remove' (manager by default)
 *   override ... 'customers.alert_override' (manager by default) — the person
 *                signed in, or someone who holds it typing their PIN on this
 *                screen (the shop's counter PINs, patches/0195).
 * Guard first, service role second (rule 10).
 */

const UUID = /^[0-9a-f-]{36}$/i

const kindsOf = (v: unknown): AlertKind[] => [...new Set((Array.isArray(v) ? v : []).filter(isAlertKind))]

async function shopCtx() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  return { ctx, tenantId: ctx.tenantId }
}

async function customerInShop(tenantId: string, customerId: string): Promise<boolean> {
  const { data } = await createAdminClient()
    .from('customers')
    .select('id')
    .eq('tenant_id', tenantId)
    .eq('id', customerId)
    .is('deleted_at', null)
    .maybeSingle()
  return !!data
}

export type AlertActionError = 'validation_failed' | 'not_found' | 'generic'

export async function addCustomerAlertAction(input: {
  customerId: string
  body: string
  blocks: boolean
  appliesTo: string[]
}): Promise<{ ok: true } | { ok: false; error: AlertActionError }> {
  const body = String(input.body ?? '').trim()
  const appliesTo = cleanAppliesTo(input.appliesTo)
  if (!UUID.test(String(input.customerId)) || body.length < 1 || body.length > ALERT_BODY_MAX || appliesTo.length === 0) {
    return { ok: false, error: 'validation_failed' }
  }
  const { tenantId } = await shopCtx()
  const { userId } = await requirePermission(tenantId, 'customers.alerts')
  if (!(await customerInShop(tenantId, input.customerId))) return { ok: false, error: 'not_found' }

  const { data, error } = await createAdminClient()
    .from('customer_alerts')
    .insert({
      tenant_id: tenantId,
      customer_id: input.customerId,
      body,
      blocks: input.blocks === true,
      applies_to: appliesTo,
      created_by: userId,
    })
    .select('id')
    .single()
  if (error || !data) {
    console.error('[customer-alerts] add', error?.message)
    return { ok: false, error: 'generic' }
  }
  await logAudit({
    tenantId,
    userId,
    action: 'customer_alert_add',
    tableName: 'customer_alerts',
    recordId: data.id,
    changes: { customer_id: input.customerId, body, blocks: input.blocks === true, applies_to: appliesTo },
  })
  revalidatePath(`/customers/${input.customerId}`)
  return { ok: true }
}

export async function removeCustomerAlertAction(input: {
  alertId: string
}): Promise<{ ok: true } | { ok: false; error: AlertActionError }> {
  if (!UUID.test(String(input.alertId))) return { ok: false, error: 'validation_failed' }
  const { tenantId } = await shopCtx()
  const { userId } = await requirePermission(tenantId, 'customers.alerts_remove')
  const admin = createAdminClient()
  const { data: alert } = await admin
    .from('customer_alerts')
    .select('id, customer_id, body, blocks, applies_to')
    .eq('id', input.alertId)
    .eq('tenant_id', tenantId)
    .is('removed_at', null)
    .maybeSingle()
  if (!alert) return { ok: false, error: 'not_found' }
  const { error } = await admin
    .from('customer_alerts')
    .update({ removed_at: new Date().toISOString(), removed_by: userId })
    .eq('id', alert.id)
    .eq('tenant_id', tenantId)
  if (error) {
    console.error('[customer-alerts] remove', error.message)
    return { ok: false, error: 'generic' }
  }
  await logAudit({
    tenantId,
    userId,
    action: 'customer_alert_remove',
    tableName: 'customer_alerts',
    recordId: alert.id,
    changes: { customer_id: alert.customer_id, body: alert.body, blocks: alert.blocks, applies_to: alert.applies_to },
  })
  revalidatePath(`/customers/${alert.customer_id}`)
  return { ok: true }
}

export type PickedCustomerAlerts = {
  /** The alerts that come up for this transaction (warnings and blocks). */
  alerts: CustomerAlert[]
  banned: boolean
  bannedReason: string | null
  blocked: boolean
  /** The signed-in person may override it themselves. */
  canOverride: boolean
  /** The shop has counter PINs on: someone else may approve with theirs. */
  pinApproval: boolean
}

/**
 * What comes up when this customer is picked (staff only). `kinds` = the
 * transactions the screen can write (New sale: a sale or a layaway).
 */
export async function alertsForPickedCustomerAction(
  customerId: string,
  kinds: AlertKind[],
): Promise<PickedCustomerAlerts | null> {
  const ks = kindsOf(kinds)
  if (!UUID.test(String(customerId)) || ks.length === 0) return null
  const { tenantId } = await shopCtx()
  await requireStaff(tenantId)
  if (!(await customerInShop(tenantId, customerId))) return null
  const s = await loadCustomerAlerts(tenantId, customerId)
  const alerts = s.alerts.filter((a) => ks.some((k) => alertsFor([a], k).length > 0))
  const blocked = ks.some((k) => isBlocked(blockingFor(s.alerts, s.banned, k)))
  if (alerts.length === 0 && !s.banned) return null
  let pinApproval = false
  if (blocked) {
    const { data } = await createAdminClient()
      .from('settings')
      .select('counter_pin_enabled')
      .eq('tenant_id', tenantId)
      .maybeSingle()
    pinApproval = data?.counter_pin_enabled === true
  }
  return {
    alerts,
    banned: s.banned,
    bannedReason: s.bannedReason,
    blocked,
    canOverride: blocked ? await hasPermission(tenantId, 'customers.alert_override') : false,
    pinApproval,
  }
}

export type OverrideResult =
  | { ok: true; approvedBy: string | null }
  | { ok: false; error: 'validation_failed' | 'not_found' | 'not_blocked' | 'not_allowed' | 'pin_wrong' | 'pin_locked' | 'pin_off' | 'generic' }

/**
 * Let this customer's transaction through what blocks it now. Without a PIN:
 * the signed-in person must hold 'customers.alert_override'. With a PIN: the
 * person whose PIN it is must hold it (they approve on the clerk's screen;
 * the clerk stays signed in). The transaction's own action finds it
 * (customerAlertGate) — the form carries nothing.
 */
export async function overrideCustomerAlertsAction(input: {
  customerId: string
  kinds: AlertKind[]
  reason: string
  pin?: string
}): Promise<OverrideResult> {
  const reason = String(input.reason ?? '').trim()
  const ks = kindsOf(input.kinds)
  if (!UUID.test(String(input.customerId)) || ks.length === 0 || reason.length > ALERT_OVERRIDE_REASON_MAX) {
    return { ok: false, error: 'validation_failed' }
  }
  const { ctx, tenantId } = await shopCtx()
  await requireStaff(tenantId)
  if (!(await customerInShop(tenantId, input.customerId))) return { ok: false, error: 'not_found' }

  let approver = ctx.userId
  let via: 'self' | 'pin' = 'self'
  const pin = typeof input.pin === 'string' ? input.pin.trim() : ''
  const admin = createAdminClient()
  if (pin) {
    const m = await matchPin(tenantId, pin, ctx.userId)
    if (m.status === 'error') return { ok: false, error: 'generic' }
    if (m.status === 'off') return { ok: false, error: 'pin_off' }
    if (m.status === 'locked') return { ok: false, error: 'pin_locked' }
    if (m.status !== 'ok') return { ok: false, error: 'pin_wrong' }
    const { permissions } = await permissionsAt(admin, m.userId, tenantId)
    if (!permissions.has('customers.alert_override')) return { ok: false, error: 'not_allowed' }
    approver = m.userId
    via = m.userId === ctx.userId ? 'self' : 'pin'
  } else if (!(await hasPermission(tenantId, 'customers.alert_override'))) {
    return { ok: false, error: 'not_allowed' }
  }

  // One override per kind of transaction that is blocked now.
  const s = await loadCustomerAlerts(tenantId, input.customerId)
  const rows = ks
    .map((kind) => ({ kind, now: blockingFor(s.alerts, s.banned, kind) }))
    .filter((r) => isBlocked(r.now))
  if (rows.length === 0) return { ok: false, error: 'not_blocked' }

  const { data, error } = await admin
    .from('customer_alert_overrides')
    .insert(
      rows.map((r) => ({
        tenant_id: tenantId,
        customer_id: input.customerId,
        kind: r.kind,
        alert_ids: r.now.alertIds,
        banned: r.now.banned,
        reason: reason || null,
        requested_by: ctx.userId,
        approved_by: approver,
        via,
      })),
    )
    .select('id, kind')
  if (error || !data?.length) {
    console.error('[customer-alerts] override', error?.message)
    return { ok: false, error: 'generic' }
  }
  for (const d of data) {
    const r = rows.find((x) => x.kind === d.kind)!
    await logAudit({
      tenantId,
      userId: approver,
      action: 'customer_alert_override',
      tableName: 'customer_alert_overrides',
      recordId: d.id,
      changes: { customer_id: input.customerId, kind: d.kind, alert_ids: r.now.alertIds, banned: r.now.banned, reason: reason || null, requested_by: ctx.userId, via },
    })
  }

  let approvedBy: string | null = null
  if (via === 'pin') {
    const { data: p } = await admin.from('profiles').select('full_name, username, email').eq('id', approver).maybeSingle()
    approvedBy = p?.full_name || p?.username || p?.email || null
  }
  return { ok: true, approvedBy }
}
