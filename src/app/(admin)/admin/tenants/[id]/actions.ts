'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { changeVoiceWithBilling } from '@/lib/saas/voice-server'
import type { BillingRefusal } from '@/lib/saas/addons-server'
import { cleanVoiceInput } from '@/lib/voice/retell'
import { VOICE_FACT_COLUMNS, voiceFactsOf } from '@/lib/voice/calls-server'
import { pushStoreAgent, type PushStep } from '@/lib/voice/retell-api'
import { beginMessage } from '@/lib/voice/prompt'
import { cleanTransferSchedule, defaultTransfer, readTransferSchedule, type ScheduleError } from '@/lib/voice/transfer-schedule'
import { requireSuperAdmin } from '@/lib/supabase/guards'
import { logAudit } from '@/lib/audit'
import { tenantContactShape } from '@/lib/validations/tenant-profile'
import { moduleOffBlockers, type ModuleKey } from '@/lib/admin/tenants-server'
import { after } from 'next/server'
import { exportDownloadUrl, queueExport, runExport } from '@/lib/data-export/server'
import { changeLocationsWithBilling } from '@/lib/saas/plan-locations-server'
import { planLocationErrorCode } from '@/lib/saas/plan-locations'

/**
 * Admin → Tenants → one store (Eddy, 2026-12-04, modeled on Luna Azul's
 * agency page). Superadmin only; every change is audited on the store.
 *
 * Not edited here on purpose:
 *  - jurisdiction + timezone: Settings → Compliance, where the shop's own
 *    periods are checked against the state (one write path, rule 18);
 *  - tenant_type / parent_tenant_id: only tenant_convert_to_chain (rule 51);
 *  - store type: setTenantStoreTypeAction (menu/actions.ts, rule 52);
 *  - the plan: Admin → Billing (setTenantPlanAction).
 */

const profileSchema = z.object({
  ...tenantContactShape,
  notes: z
    .preprocess((v) => (typeof v === 'string' && v.trim() === '' ? null : v), z.string().max(2000).nullable().optional())
    .transform((v) => v ?? null),
})

export type TenantProfileState = { ok?: boolean; error?: 'not_found' | 'failed'; fieldErrors?: Record<string, string> }

export async function saveTenantProfileAction(tenantId: string, formData: FormData): Promise<TenantProfileState> {
  const { admin, userId } = await requireSuperAdmin()
  if (!z.uuid().safeParse(tenantId).success) return { error: 'not_found' }
  const parsed = profileSchema.safeParse(Object.fromEntries([...Object.keys(profileSchema.shape)].map((k) => [k, formData.get(k)])))
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {}
    for (const i of parsed.error.issues) if (i.path[0]) fieldErrors[String(i.path[0])] = 'invalid'
    return { fieldErrors }
  }
  const v = parsed.data
  const { data: before } = await admin.from('tenants').select('id, name, dba, email, phone, address, city, state, zip, agency_store_id, notes').eq('id', tenantId).maybeSingle()
  if (!before) return { error: 'not_found' }
  const { error } = await admin
    .from('tenants')
    .update({ ...v, updated_at: new Date().toISOString() })
    .eq('id', tenantId)
  if (error) {
    console.error('[admin.tenant] profile', error.message)
    return { error: 'failed' }
  }
  const changed = (Object.keys(v) as Array<keyof typeof v>).filter((k) => (before[k] ?? null) !== (v[k] ?? null))
  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'tenants',
    recordId: tenantId,
    changes: { via: 'admin', fields_changed: changed, name: v.name },
  })
  revalidatePath(`/admin/tenants/${tenantId}`)
  revalidatePath('/admin/tenants')
  return { ok: true }
}

export type TenantModulesResult =
  | { ok: true }
  | { ok: false; error: 'not_found' | 'failed' }
  | { ok: false; error: 'module_in_use'; blockers: Partial<Record<ModuleKey, number>> }

/**
 * The store's modules (has_pawn / has_repair / has_retail / has_firearms)
 * and whether it shares anonymous numbers with market data (rule 36).
 * Turning a module OFF is refused while it still holds open business
 * (moduleOffBlockers): open pawn tickets, open repair tickets, active
 * layaways, firearms on the gun log.
 */
export async function saveTenantModulesAction(
  tenantId: string,
  input: Record<ModuleKey | 'share_market_data' | 'has_clienteling', boolean>,
): Promise<TenantModulesResult> {
  const { admin, userId } = await requireSuperAdmin()
  if (!z.uuid().safeParse(tenantId).success) return { ok: false, error: 'not_found' }
  const parsed = z
    .object({
      has_pawn: z.boolean(),
      has_repair: z.boolean(),
      has_retail: z.boolean(),
      has_firearms: z.boolean(),
      share_market_data: z.boolean(),
      has_clienteling: z.boolean(),
    })
    .safeParse(input)
  if (!parsed.success) return { ok: false, error: 'failed' }
  const v = parsed.data
  const { data: before } = await admin
    .from('tenants')
    .select('has_pawn, has_repair, has_retail, has_firearms, share_market_data, has_clienteling')
    .eq('id', tenantId)
    .maybeSingle()
  if (!before) return { ok: false, error: 'not_found' }

  const off = (['has_pawn', 'has_repair', 'has_retail', 'has_firearms'] as const).filter((k) => before[k] && !v[k])
  if (off.length) {
    let blockers: Partial<Record<ModuleKey, number>>
    try {
      blockers = await moduleOffBlockers(tenantId, off)
    } catch (e) {
      console.error('[admin.tenant] module check', e instanceof Error ? e.message : e)
      return { ok: false, error: 'failed' }
    }
    if (Object.keys(blockers).length) return { ok: false, error: 'module_in_use', blockers }
  }

  const { error } = await admin.from('tenants').update({ ...v, updated_at: new Date().toISOString() }).eq('id', tenantId)
  if (error) {
    console.error('[admin.tenant] modules', error.message)
    return { ok: false, error: 'failed' }
  }
  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'tenants',
    recordId: tenantId,
    changes: { via: 'admin', modules_before: before, modules_after: v },
  })
  revalidatePath(`/admin/tenants/${tenantId}`)
  revalidatePath('/admin/tenants')
  return { ok: true }
}

export type VoiceSaveResult =
  | { ok: true }
  | { ok: false; error: 'not_found' | 'bad_agent' | 'bad_number' | 'bad_transfer' | 'transfer_is_ai' | 'agent_needed' | 'agent_taken' | 'failed' | BillingRefusal }
  | { ok: false; error: ScheduleError; row: number }

/**
 * AI phone answering for one store (patches/0317): the switch, its Retell
 * agent and number. Turning it on needs the agent (the webhook only takes
 * that agent's calls). The switch goes through changeVoiceWithBilling (Stripe
 * first when it starts the add-on). Superadmin only; audited.
 */
export async function saveVoiceAnsweringAction(
  tenantId: string,
  input: { enabled: boolean; agentId: string; number: string; transferNumber: string; schedule: unknown },
): Promise<VoiceSaveResult> {
  const { admin, userId } = await requireSuperAdmin()
  if (!z.uuid().safeParse(tenantId).success) return { ok: false, error: 'not_found' }
  const clean = cleanVoiceInput(input)
  if (!clean.ok) return { ok: false, error: clean.error }
  const sched = cleanTransferSchedule(input.schedule, clean.number)
  if (!sched.ok) return { ok: false, error: sched.error, row: sched.row }
  const enabled = input.enabled === true
  if (enabled && !clean.agentId) return { ok: false, error: 'agent_needed' }
  const { data: before } = await admin.from('tenants').select('has_voice_answering, retell_agent_id, retell_number, retell_transfer_number, retell_transfer_schedule').eq('id', tenantId).maybeSingle()
  if (!before) return { ok: false, error: 'not_found' }
  const write = async (): Promise<VoiceSaveResult> => {
    const { error } = await admin
      .from('tenants')
      .update({ has_voice_answering: enabled, retell_agent_id: clean.agentId, retell_number: clean.number, retell_transfer_number: clean.transferNumber, retell_transfer_schedule: sched.rules, updated_at: new Date().toISOString() })
      .eq('id', tenantId)
    if (error) {
      if (/uq_tenants_retell_agent/.test(error.message)) return { ok: false, error: 'agent_taken' }
      console.error('[admin.tenant] voice', error.message)
      return { ok: false, error: 'failed' }
    }
    return { ok: true }
  }
  const r =
    enabled === before.has_voice_answering
      ? await write()
      : await changeVoiceWithBilling({ tenantId, actorId: userId, reason: enabled ? 'voice_on' : 'voice_off', on: enabled, write })
  if (!r.ok) return r
  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'tenants',
    recordId: tenantId,
    changes: { via: 'admin', voice_before: before, voice_after: { has_voice_answering: enabled, retell_agent_id: clean.agentId, retell_number: clean.number, retell_transfer_number: clean.transferNumber, retell_transfer_schedule: sched.rules } },
  })
  revalidatePath(`/admin/tenants/${tenantId}`)
  return { ok: true }
}

export type VoicePushResult =
  | { ok: true; numberLinked: boolean }
  | { ok: false; error: 'not_found' | 'no_agent' | 'prompt' | 'failed' }
  | { ok: false; error: 'retell'; step: PushStep; detail: string }

/**
 * Save the store's AI agent prompt and send it to Retell (patches/0318): a new
 * draft of the store's agent with this prompt, the store's greeting, end call
 * + transfer (to the transfer number, else the store's own line), Sol's webhook and the post-call fields,
 * published; then the store's AI number is pointed at it. Superadmin only;
 * audited (never the prompt's text in full).
 */
export async function pushVoiceAgentAction(tenantId: string, promptIn: string): Promise<VoicePushResult> {
  const { admin, userId } = await requireSuperAdmin()
  if (!z.uuid().safeParse(tenantId).success) return { ok: false, error: 'not_found' }
  const prompt = String(promptIn ?? '').trim()
  if (prompt.length < 50 || prompt.length > 30000) return { ok: false, error: 'prompt' }
  const { data: t, error } = await admin.from('tenants').select('retell_agent_id, retell_number, retell_transfer_number, retell_transfer_schedule, ' + VOICE_FACT_COLUMNS).eq('id', tenantId).maybeSingle()
  if (error) return { ok: false, error: 'failed' }
  if (!t) return { ok: false, error: 'not_found' }
  const row = t as unknown as { retell_agent_id: string | null; retell_number: string | null; retell_transfer_number: string | null; retell_transfer_schedule: unknown } & Parameters<typeof voiceFactsOf>[0]
  if (!row.retell_agent_id) return { ok: false, error: 'no_agent' }
  const { error: saveErr } = await admin.from('tenants').update({ retell_prompt: prompt, updated_at: new Date().toISOString() }).eq('id', tenantId)
  if (saveErr) return { ok: false, error: 'failed' }
  const facts = voiceFactsOf(row)
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? '').replace(/\/$/, '')
  const r = await pushStoreAgent({
    agentId: row.retell_agent_id,
    agentName: `${facts.name} (Sol)`,
    prompt,
    beginMessage: beginMessage(facts.name),
    transferTo: defaultTransfer({ retell_transfer_number: row.retell_transfer_number, phone: facts.phone }),
    hasSchedule: readTransferSchedule(row.retell_transfer_schedule).length > 0,
    webhookUrl: `${appUrl}/api/webhooks/retell/${tenantId}`,
    inboundUrl: `${appUrl}/api/webhooks/retell/${tenantId}/inbound`,
    repairStatusUrl: facts.hasRepair ? `${appUrl}/api/webhooks/retell/${tenantId}/repair-status` : null,
    layawayStatusUrl: facts.hasRetail ? `${appUrl}/api/webhooks/retell/${tenantId}/layaway-status` : null,
    callerLookupUrl: facts.hasRepair || facts.hasRetail ? `${appUrl}/api/webhooks/retell/${tenantId}/caller-lookup` : null,
    number: row.retell_number,
  })
  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'tenants',
    recordId: tenantId,
    changes: { via: 'admin', retell_push: r.ok ? { ok: true, version: r.version, number_linked: r.numberLinked } : { ok: false, step: r.step, error: r.error }, prompt_chars: prompt.length },
  })
  revalidatePath(`/admin/tenants/${tenantId}`)
  if (!r.ok) return { ok: false, error: 'retell', step: r.step, detail: r.error }
  await admin.from('tenants').update({ retell_pushed_at: new Date().toISOString() }).eq('id', tenantId)
  return { ok: true, numberLinked: r.numberLinked }
}

export type TenantDeleteResult = { ok: true } | { ok: false; error: 'not_found' | 'still_active' | 'reason_required' | 'has_live_branches' | 'failed' }

/**
 * Soft-delete a store (patches/0200; Eddy, 2026-12-04). Only a DISABLED
 * store, with a reason. Nothing of it is removed — it leaves every list and
 * can be restored. An HQ only once every branch under it is disabled (a
 * live branch keeps reaching sister stores through it).
 */
export async function deleteTenantAction(tenantId: string, reasonIn: string): Promise<TenantDeleteResult> {
  const { admin, userId } = await requireSuperAdmin()
  if (!z.uuid().safeParse(tenantId).success) return { ok: false, error: 'not_found' }
  const reason = String(reasonIn ?? '').trim().slice(0, 500)
  if (!reason) return { ok: false, error: 'reason_required' }
  const { data: t } = await admin.from('tenants').select('id, tenant_type, is_active, deleted_at').eq('id', tenantId).maybeSingle()
  if (!t) return { ok: false, error: 'not_found' }
  if (t.deleted_at) return { ok: true }
  if (t.is_active) return { ok: false, error: 'still_active' }
  if (t.tenant_type === 'chain_hq') {
    const { count, error } = await admin
      .from('tenants')
      .select('id', { count: 'exact', head: true })
      .eq('parent_tenant_id', tenantId)
      .eq('is_active', true)
    if (error) return { ok: false, error: 'failed' }
    if ((count ?? 0) > 0) return { ok: false, error: 'has_live_branches' }
  }
  const { error } = await admin
    .from('tenants')
    .update({ deleted_at: new Date().toISOString(), deleted_by: userId, deleted_reason: reason })
    .eq('id', tenantId)
    .is('deleted_at', null)
  if (error) {
    console.error('[admin.tenant] delete', error.message)
    return { ok: false, error: 'failed' }
  }
  await logAudit({ tenantId, userId, action: 'tenant_deleted', tableName: 'tenants', recordId: tenantId, changes: { via: 'admin', reason } })
  revalidatePath(`/admin/tenants/${tenantId}`)
  revalidatePath('/admin/tenants')
  return { ok: true }
}

/** Undo a soft delete: the store comes back DISABLED (enable it on its page). */
export async function restoreTenantAction(tenantId: string): Promise<{ ok: true } | { ok: false; error: 'not_found' | 'failed' }> {
  const { admin, userId } = await requireSuperAdmin()
  if (!z.uuid().safeParse(tenantId).success) return { ok: false, error: 'not_found' }
  const { data: t } = await admin.from('tenants').select('id, deleted_at, deleted_reason').eq('id', tenantId).maybeSingle()
  if (!t) return { ok: false, error: 'not_found' }
  if (!t.deleted_at) return { ok: true }
  const { error } = await admin
    .from('tenants')
    .update({ deleted_at: null, deleted_by: null, deleted_reason: null })
    .eq('id', tenantId)
  if (error) {
    console.error('[admin.tenant] restore', error.message)
    return { ok: false, error: 'failed' }
  }
  await logAudit({
    tenantId,
    userId,
    action: 'tenant_restored',
    tableName: 'tenants',
    recordId: tenantId,
    changes: { via: 'admin', was_deleted_at: t.deleted_at, was_reason: t.deleted_reason },
  })
  revalidatePath(`/admin/tenants/${tenantId}`)
  revalidatePath('/admin/tenants')
  return { ok: true }
}

export type TenantActiveResult =
  | { ok: true }
  | { ok: false; error: 'not_found' | 'name_mismatch' | 'has_active_branches' | 'deleted' | 'failed' }
  /** Re-enabling a location above the plan (rule 76): `plan_location_limit:<n>` or a billing refusal. */
  | { ok: false; error: string }

/**
 * Enable / disable a store. Disabled = nobody signs in to it (memberships of
 * an inactive tenant are not resolved, lib/supabase/tenant-role). Disabling
 * asks for the store's name typed back. A chain HQ is disabled only after
 * its branches (its chain admins reach them through it).
 */
export async function setTenantActiveAction(tenantId: string, active: boolean, typedName: string): Promise<TenantActiveResult> {
  const { admin, userId } = await requireSuperAdmin()
  if (!z.uuid().safeParse(tenantId).success || typeof active !== 'boolean') return { ok: false, error: 'not_found' }
  const { data: t } = await admin
    .from('tenants')
    .select('id, name, dba, tenant_type, parent_tenant_id, is_active, deleted_at')
    .eq('id', tenantId)
    .maybeSingle()
  if (!t) return { ok: false, error: 'not_found' }
  if (t.is_active === active) return { ok: true }
  // A deleted store is restored first (patches/0200: never active while deleted).
  if (active && t.deleted_at) return { ok: false, error: 'deleted' }
  if (!active) {
    const typed = String(typedName ?? '').trim().toLowerCase()
    const names = [t.name, t.dba].filter((n): n is string => !!n?.trim()).map((n) => n.trim().toLowerCase())
    if (!names.includes(typed)) return { ok: false, error: 'name_mismatch' }
    if (t.tenant_type === 'chain_hq') {
      const { count, error } = await admin
        .from('tenants')
        .select('id', { count: 'exact', head: true })
        .eq('parent_tenant_id', tenantId)
        .eq('is_active', true)
      if (error) return { ok: false, error: 'failed' }
      if ((count ?? 0) > 0) return { ok: false, error: 'has_active_branches' }
    }
  }
  const write = async (): Promise<{ ok: boolean }> => {
    const { error } = await admin.from('tenants').update({ is_active: active, updated_at: new Date().toISOString() }).eq('id', tenantId)
    if (error) console.error('[admin.tenant] active', error.message)
    return { ok: !error }
  }
  // A shop floor is a location of its billing store (rule 76): enabling one
  // above the plan is an extra location (Stripe first) or refused while those
  // are not sold; disabling one is never refused. A chain HQ is no location.
  const written =
    t.tenant_type === 'chain_hq'
      ? await write()
      : await changeLocationsWithBilling({
          billingStoreId: t.parent_tenant_id ?? t.id,
          delta: active ? 1 : -1,
          actorId: userId,
          reason: active ? 'location_enabled' : 'location_disabled',
          write,
        })
  if (!written.ok) {
    const refused = written as { error?: string; included?: number }
    return { ok: false, error: refused.error ? planLocationErrorCode({ error: refused.error, included: refused.included }) : 'failed' }
  }
  await logAudit({
    tenantId,
    userId,
    action: 'tenant_active_change',
    tableName: 'tenants',
    recordId: tenantId,
    changes: { via: 'admin', is_active: active },
  })
  // A closed store's data belongs to the store (patches/0201): its export is
  // made right away, for the superadmin to hand to the owner (who can no
  // longer sign in). An HQ holds no shop data.
  if (!active && t.tenant_type !== 'chain_hq') await queueStoreExport(tenantId, userId)
  revalidatePath(`/admin/tenants/${tenantId}`)
  revalidatePath('/admin/tenants')
  return { ok: true }
}

async function queueStoreExport(tenantId: string, userId: string) {
  try {
    const job = await queueExport(tenantId, 'store_closed', userId)
    if (job.existing) return
    await logAudit({ tenantId, userId, action: 'data_export_requested', tableName: 'data_export_jobs', recordId: job.jobId, changes: { reason: 'store_closed', via: 'admin' } })
    after(() => runExport(job.jobId))
  } catch (e) {
    // Not fatal for the disable: the admin can press "Prepare a new export"
    // on the store's Data tab.
    console.error('[admin.tenant] export not queued', e instanceof Error ? e.message : e)
  }
}

/** Data tab: make an export of this store now (superadmin). */
export async function adminRequestExportAction(tenantId: string): Promise<{ ok: true; existing: boolean } | { ok: false }> {
  const { userId } = await requireSuperAdmin()
  if (!z.uuid().safeParse(tenantId).success) return { ok: false }
  try {
    const job = await queueExport(tenantId, 'owner_request', userId)
    if (!job.existing) {
      await logAudit({ tenantId, userId, action: 'data_export_requested', tableName: 'data_export_jobs', recordId: job.jobId, changes: { reason: 'owner_request', via: 'admin' } })
      after(() => runExport(job.jobId))
    }
    revalidatePath('/admin/tenants/' + tenantId)
    return { ok: true, existing: job.existing }
  } catch (e) {
    console.error('[admin.tenant] export', e instanceof Error ? e.message : e)
    return { ok: false }
  }
}

/** Data tab: a 1-hour link to one finished export of this store (superadmin). */
export async function adminExportDownloadAction(tenantId: string, jobId: string): Promise<{ ok: true; url: string } | { ok: false }> {
  const { userId } = await requireSuperAdmin()
  if (!z.uuid().safeParse(tenantId).success) return { ok: false }
  const url = await exportDownloadUrl(tenantId, String(jobId ?? ''))
  if (!url) return { ok: false }
  await logAudit({ tenantId, userId, action: 'data_export_downloaded', tableName: 'data_export_jobs', recordId: jobId, changes: { via: 'admin' } })
  return { ok: true, url }
}
