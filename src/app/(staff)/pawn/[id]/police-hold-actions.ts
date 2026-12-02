'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { getCtx } from '@/lib/supabase/ctx'
import { requireRoleInTenant } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { POLICE_HOLD_ROLES, POLICE_RELEASE_ROLES } from '@/lib/pawn/police-hold'

type Result = { ok: true } | { ok: false; error: 'invalid' | 'loan_not_open' | 'item_not_on_ticket' | 'hold_not_active' | 'generic' }

const opt = (max: number) => z.string().trim().max(max).optional().transform((v) => (v ? v : null))

const placeSchema = z.object({
  loanId: z.uuid(),
  itemId: z.union([z.uuid(), z.literal('')]).optional().transform((v) => (v ? v : null)),
  agency: z.string().trim().min(2).max(160),
  badge: z.string().trim().min(1).max(40),
  officer: opt(120),
  caseNumber: opt(80),
  notes: opt(2000),
})

const known = (m: string | undefined): Result => {
  const e = (['loan_not_open', 'item_not_on_ticket', 'hold_not_active'] as const).find((k) => (m ?? '').includes(k))
  return { ok: false, error: e ?? 'generic' }
}

/** Place a police hold on a pawn ticket: agency / jurisdiction + badge required. */
export async function placePoliceHoldAction(input: z.input<typeof placeSchema>): Promise<Result> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  // Module gate (rule 16): no police hold in a shop whose pawn module is off.
  const { data: tenant } = await ctx.supabase.from('tenants').select('has_pawn').eq('id', ctx.tenantId).maybeSingle()
  if (!tenant?.has_pawn) redirect('/dashboard')
  const { userId } = await requireRoleInTenant(ctx.tenantId, POLICE_HOLD_ROLES)
  const p = placeSchema.safeParse(input)
  if (!p.success) return { ok: false, error: 'invalid' }
  const v = p.data
  const { data, error } = await createAdminClient().rpc('police_hold_place', {
    p_tenant_id: ctx.tenantId,
    p_user_id: userId,
    p_loan_id: v.loanId,
    p_item_id: v.itemId,
    p_agency: v.agency,
    p_badge: v.badge,
    p_officer: v.officer,
    p_case: v.caseNumber,
    p_notes: v.notes,
  } as never)
  if (error || !data) return known(error?.message)
  await logAudit({
    tenantId: ctx.tenantId, userId, action: 'police_hold_place', tableName: 'loans', recordId: v.loanId,
    changes: { hold_id: data, agency: v.agency, badge_number: v.badge, officer_name: v.officer, case_number: v.caseNumber, collateral_item_id: v.itemId },
  })
  revalidatePath(`/pawn/${v.loanId}`)
  return { ok: true }
}

const releaseSchema = z.object({ holdId: z.uuid(), reason: z.string().trim().min(3).max(500) })

/** Release a hold (owner / manager / chain admin), with the reason. */
export async function releasePoliceHoldAction(input: z.input<typeof releaseSchema>): Promise<Result> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  // Module gate (rule 16).
  const { data: tenant } = await ctx.supabase.from('tenants').select('has_pawn').eq('id', ctx.tenantId).maybeSingle()
  if (!tenant?.has_pawn) redirect('/dashboard')
  const { userId } = await requireRoleInTenant(ctx.tenantId, POLICE_RELEASE_ROLES)
  const p = releaseSchema.safeParse(input)
  if (!p.success) return { ok: false, error: 'invalid' }
  const { data: loanId, error } = await createAdminClient().rpc('police_hold_release', {
    p_tenant_id: ctx.tenantId,
    p_user_id: userId,
    p_hold_id: p.data.holdId,
    p_reason: p.data.reason,
  })
  if (error || !loanId) return known(error?.message)
  await logAudit({
    tenantId: ctx.tenantId, userId, action: 'police_hold_release', tableName: 'loans', recordId: loanId as string,
    changes: { hold_id: p.data.holdId, reason: p.data.reason },
  })
  revalidatePath(`/pawn/${loanId}`)
  return { ok: true }
}
