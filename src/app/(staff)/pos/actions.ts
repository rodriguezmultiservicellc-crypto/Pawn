'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { getCtx } from '@/lib/supabase/ctx'
import { requireRoleInTenant } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  closeRegisterSchema,
  openRegisterSchema,
} from '@/lib/validations/pos'
import { logAudit } from '@/lib/audit'
import { cashVariance } from '@/lib/pos/register'
import { DRAWER_TENDERS } from '@/lib/pos/drawer-cash-lines'
import { DENOMINATIONS, cashToBank, denominationTotal, type Denomination } from '@/lib/pos/registers'
import { loadRegisters, loadSessionMoney } from '@/lib/pos/registers-server'

/**
 * Register-session actions (open / close), one drawer per register
 * (patches/0189). Sale + return + layaway actions live next to their pages.
 *
 * Roles: opening / closing requires owner / manager / chain_admin.
 */

export type RegisterActionResult = { error?: string; ok?: boolean; sessionId?: string }

const OPEN_CLOSE_ROLES = ['owner', 'manager', 'chain_admin'] as const

// ── Open register ──────────────────────────────────────────────────────────

export async function openRegisterAction(
  formData: FormData,
): Promise<RegisterActionResult> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const tenantId = ctx.tenantId

  const { userId } = await requireRoleInTenant(tenantId, OPEN_CLOSE_ROLES)

  const parsed = openRegisterSchema.safeParse({
    register_id: formData.get('register_id'),
    opening_cash: formData.get('opening_cash'),
    notes: formData.get('notes'),
  })
  if (!parsed.success) return { error: 'validation_failed' }
  const v = parsed.data

  // This shop's register, in use (the trigger checks again).
  const register = (await loadRegisters(tenantId)).find((r) => r.id === v.register_id && r.is_active)
  if (!register) return { error: 'register_not_found' }

  // register_sessions: staff RLS; written with the service role after the
  // role check, like the rest of the register code.
  const admin = createAdminClient()
  const { data: row, error } = await admin
    .from('register_sessions')
    .insert({
      tenant_id: tenantId,
      register_id: register.id,
      status: 'open',
      opened_by: userId,
      opening_cash: v.opening_cash,
      notes: v.notes,
    })
    .select('id')
    .single()
  if (error || !row) {
    if (error?.message.includes('session_already_open')) return { error: 'sessionAlreadyOpen' }
    return { error: 'open_failed' }
  }

  await logAudit({
    tenantId,
    userId,
    action: 'register_open',
    tableName: 'register_sessions',
    recordId: row.id,
    changes: { register: register.name, opening_cash: v.opening_cash, notes: v.notes ?? null },
  })

  revalidatePath('/pos')
  return { ok: true, sessionId: row.id }
}

// ── Close register ─────────────────────────────────────────────────────────

export async function closeRegisterAction(
  formData: FormData,
): Promise<RegisterActionResult> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const tenantId = ctx.tenantId

  const { userId } = await requireRoleInTenant(tenantId, OPEN_CLOSE_ROLES)

  const parsed = closeRegisterSchema.safeParse({
    session_id: formData.get('session_id'),
    closing_cash_counted: formData.get('closing_cash_counted'),
    denominations: formData.get('denominations'),
    counted_card: formData.get('counted_card'),
    counted_check: formData.get('counted_check'),
    counted_transfer: formData.get('counted_transfer'),
    counted_other: formData.get('counted_other'),
    closing_float: formData.get('closing_float'),
    notes: formData.get('notes'),
  })
  if (!parsed.success) return { error: 'validation_failed' }
  const v = parsed.data

  const admin = createAdminClient()
  const { data: session } = await admin
    .from('register_sessions')
    .select('id, tenant_id, register_id, opening_cash, opened_at, status, notes')
    .eq('id', v.session_id)
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .maybeSingle()
  if (!session) return { error: 'session_not_found' }
  if (session.status !== 'open') return { error: 'session_not_open' }
  const register = (await loadRegisters(tenantId)).find((r) => r.id === session.register_id)
  if (!register) return { error: 'register_not_found' }

  // Counted by denomination: the server adds it up; the total typed is ignored.
  let denominations: Record<Denomination, number> | null = null
  let countedCash = v.closing_cash_counted
  if (v.denominations && v.denominations.trim()) {
    let raw: unknown
    try {
      raw = JSON.parse(v.denominations)
    } catch {
      return { error: 'validation_failed' }
    }
    if (!raw || typeof raw !== 'object') return { error: 'validation_failed' }
    const o = raw as Record<string, unknown>
    denominations = Object.fromEntries(
      DENOMINATIONS.map((d) => [d, Math.max(0, Math.min(100000, Math.floor(Number(o[d] ?? 0)) || 0))]),
    ) as Record<Denomination, number>
    countedCash = denominationTotal(denominations)
  }
  if (v.closing_float > countedCash + 0.005) return { error: 'float_over_counted' }

  // This register's money since it opened: only its sources (loadDrawerTenders
  // + maskTenders), the same numbers the open card and the report show.
  const closedAt = new Date().toISOString()
  let money: Awaited<ReturnType<typeof loadSessionMoney>>
  try {
    money = await loadSessionMoney({
      tenantId,
      sources: register.cash_sources,
      openedAt: session.opened_at,
      closedAt,
      openingCash: Number(session.opening_cash ?? 0),
    })
  } catch (err) {
    console.error('[pos.closeRegister] drawer money failed', err)
    return { error: 'drawer_cash_failed' }
  }

  const counted: Record<(typeof DRAWER_TENDERS)[number], number> = {
    cash: countedCash,
    card: v.counted_card,
    check: v.counted_check,
    transfer: v.counted_transfer,
    other: v.counted_other,
  }
  const tenders = Object.fromEntries(
    DRAWER_TENDERS.map((k) => [k, { expected: money.expected[k], counted: counted[k] }]),
  )
  const variance = cashVariance({ counted: countedCash, expected: money.expected.cash })
  const toBank = cashToBank(countedCash, v.closing_float)

  // Only a session that is STILL open closes: two clicks (or two people)
  // must not write two closes and two audit rows. The trigger gives the
  // closure number.
  const { data: closedRows, error: upErr } = await admin
    .from('register_sessions')
    .update({
      status: 'closed',
      closed_by: userId,
      closed_at: closedAt,
      closing_cash_counted: countedCash,
      card_batch_total: v.counted_card,
      expected_cash: money.expected.cash,
      cash_variance: variance,
      tenders,
      denominations,
      closing_float: v.closing_float,
      cash_to_bank: toBank,
      notes: v.notes ?? session.notes,
    })
    .eq('id', session.id)
    .eq('tenant_id', tenantId)
    .eq('status', 'open')
    .select('id, closure_number')
  if (upErr) return { error: 'close_failed' }
  if ((closedRows ?? []).length === 0) return { error: 'session_not_open' }

  await logAudit({
    tenantId,
    userId,
    action: 'register_close',
    tableName: 'register_sessions',
    recordId: session.id,
    changes: {
      register: register.name,
      closure_number: closedRows?.[0]?.closure_number ?? null,
      counted: countedCash,
      expected: money.expected.cash,
      variance,
      tenders,
      closing_float: v.closing_float,
      cash_to_bank: toBank,
      cash: money.tenders.cash,
    },
  })

  revalidatePath('/pos')
  revalidatePath(`/pos/registers/${session.id}`)
  return { ok: true, sessionId: session.id }
}
