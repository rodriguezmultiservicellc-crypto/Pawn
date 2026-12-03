'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requireRoleInTenant } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { checkRegisterSetup, isCashSource, REGISTER_SETUP_ROLES, type RegisterDraft, type RegisterSetupError } from '@/lib/pos/registers'
import { loadRegisters } from '@/lib/pos/registers-server'

export type SaveRegistersResult =
  | { ok: true }
  | { ok: false; error: 'setup'; setup: RegisterSetupError }
  | { ok: false; error: 'registers_session_open' | 'failed' }

/**
 * Settings → Registers (patches/0189): the shop's drawers and which money
 * goes in each. Written ONLY through registers_save() (one transaction,
 * every source on exactly one active register, refused while a drawer is
 * open). Guard first, service role second (rule 10). Audited.
 */
export async function saveRegistersAction(input: unknown): Promise<SaveRegistersResult> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const tenantId = ctx.tenantId
  const { userId } = await requireRoleInTenant(tenantId, [...REGISTER_SETUP_ROLES])

  if (!Array.isArray(input) || input.length === 0 || input.length > 10) return { ok: false, error: 'failed' }
  const rows: RegisterDraft[] = []
  for (const raw of input) {
    if (!raw || typeof raw !== 'object') return { ok: false, error: 'failed' }
    const o = raw as Record<string, unknown>
    const id = typeof o.id === 'string' && /^[0-9a-f-]{36}$/i.test(o.id) ? o.id : null
    rows.push({
      id,
      name: typeof o.name === 'string' ? o.name.replace(/\s+/g, ' ').trim() : '',
      cash_sources: Array.isArray(o.cash_sources) ? o.cash_sources.filter(isCashSource) : [],
      is_active: o.is_active !== false,
    })
  }
  const bad = checkRegisterSetup(rows)
  if (bad) return { ok: false, error: 'setup', setup: bad }

  // Every id must be one of this shop's registers.
  const before = await loadRegisters(tenantId)
  const known = new Set(before.map((r) => r.id))
  if (rows.some((r) => r.id && !known.has(r.id))) return { ok: false, error: 'failed' }

  const { error } = await createAdminClient().rpc('registers_save', {
    p_tenant_id: tenantId,
    p_user_id: userId,
    p_rows: rows,
  })
  if (error) {
    if (error.message.includes('registers_session_open')) return { ok: false, error: 'registers_session_open' }
    console.error('[settings.registers] save failed', error.message)
    return { ok: false, error: 'failed' }
  }

  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'registers',
    recordId: tenantId,
    changes: {
      from: before.map((r) => ({ name: r.name, sources: r.cash_sources, active: r.is_active })),
      to: rows.map((r) => ({ name: r.name, sources: r.cash_sources, active: r.is_active })),
    },
  })

  revalidatePath('/settings/registers')
  revalidatePath('/pos')
  return { ok: true }
}
