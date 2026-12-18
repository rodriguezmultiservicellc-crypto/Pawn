'use server'

/**
 * Settings → Commissions (patches/0329): the store's rates. Permission
 * 'team.commissions_rules' first, then the service role (the tables have no
 * policy). Rates are settings, not money: a rate left empty is removed. What
 * a sale already earned never changes (the ledger froze its rate).
 */

import { revalidatePath } from 'next/cache'
import { requirePermission } from '@/lib/supabase/guards'
import { getCtx } from '@/lib/supabase/ctx'
import { redirect } from 'next/navigation'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { commissionCategories, percentToRate } from '@/lib/team/commissions'
import { loadCommissionRules } from '@/lib/team/commissions-server'
import { loadActiveStaff } from '@/lib/team/staff-server'

export type SaveRatesResult = { ok: true } | { ok: false; error: 'bad_percent' | 'not_staff' | 'failed' }

export async function saveCommissionRatesAction(input: {
  people: Record<string, string>
  categories: Record<string, string>
  onlineUserId: string | null
}): Promise<SaveRatesResult> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const tenantId = ctx.tenantId
  const { userId } = await requirePermission(tenantId, 'team.commissions_rules')
  const admin = createAdminClient()

  let staff: Set<string>
  let before: Awaited<ReturnType<typeof loadCommissionRules>>
  try {
    ;[staff, before] = await Promise.all([loadActiveStaff(tenantId).then((s) => new Set(s.map((p) => p.id))), loadCommissionRules(tenantId)])
  } catch {
    return { ok: false, error: 'failed' }
  }

  const people: Array<{ user_id: string; pct: number }> = []
  for (const [id, text] of Object.entries(input.people ?? {})) {
    const r = percentToRate(String(text ?? ''))
    if (r === 'bad') return { ok: false, error: 'bad_percent' }
    if (r === null) continue
    if (!staff.has(id)) return { ok: false, error: 'not_staff' }
    people.push({ user_id: id, pct: r })
  }
  const known = new Set(commissionCategories())
  const categories: Array<{ category: string; pct: number }> = []
  for (const [key, text] of Object.entries(input.categories ?? {})) {
    if (!known.has(key)) continue
    const r = percentToRate(String(text ?? ''))
    if (r === 'bad') return { ok: false, error: 'bad_percent' }
    if (r === null) continue
    categories.push({ category: key, pct: r })
  }
  const online = input.onlineUserId || null
  if (online && !staff.has(online)) return { ok: false, error: 'not_staff' }

  // Replace the store's rates with what the page shows (settings, never money).
  const del = await admin.from('commission_rates').delete().eq('tenant_id', tenantId)
  if (del.error) return { ok: false, error: 'failed' }
  const rows = [
    ...people.map((p) => ({ tenant_id: tenantId, user_id: p.user_id, pct: p.pct, updated_by: userId })),
    ...categories.map((c) => ({ tenant_id: tenantId, category: c.category, pct: c.pct, updated_by: userId })),
  ]
  if (rows.length > 0) {
    const ins = await admin.from('commission_rates').insert(rows)
    if (ins.error) {
      console.error('[commissions] rates not saved', ins.error.message)
      return { ok: false, error: 'failed' }
    }
  }
  const set = await admin
    .from('commission_settings')
    .upsert({ tenant_id: tenantId, online_user_id: online, updated_by: userId, updated_at: new Date().toISOString() })
  if (set.error) return { ok: false, error: 'failed' }

  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'commission_rates',
    recordId: tenantId,
    changes: {
      old: { people: before.people, categories: before.categories, online_user_id: before.onlineUserId },
      new: {
        people: Object.fromEntries(people.map((p) => [p.user_id, p.pct])),
        categories: Object.fromEntries(categories.map((c) => [c.category, c.pct])),
        online_user_id: online,
      },
    },
  })
  revalidatePath('/settings/commissions')
  revalidatePath('/settings')
  return { ok: true }
}
