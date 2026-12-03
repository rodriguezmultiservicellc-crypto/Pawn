'use server'

/**
 * Messages panel actions (patches/0142): stop / resume AUTOMATIC messages on
 * one pawn ticket, repair ticket or layaway, and record a customer's answer
 * about receiving texts. Both tables have RLS with no policy, so the writer
 * functions run with the service role AFTER the role check (rule 10).
 * Only async functions are exported from this file.
 */

import { z } from 'zod'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission, requireStaff } from '@/lib/supabase/guards'
import { loadTextConsent, type TextConsentView } from '@/lib/comms/messages-panel'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { HOLD_KINDS } from '@/lib/comms/holds-kind'
import { CONSENT_SOURCES, HOLD_PERMISSION, TEXT_CONSENT_PERMISSION } from '@/lib/comms/message-roles'

/** t.messages.errors[code] */
export type MessageActionResult = { ok: true } | { ok: false; error: 'invalid' | 'not_found' | 'no_phone' | 'failed' }

const holdSchema = z.object({
  kind: z.enum(HOLD_KINDS),
  id: z.string().uuid(),
  stop: z.boolean(),
  reason: z.string().trim().max(500).optional(),
})

export async function setAutoMessagesAction(input: unknown): Promise<MessageActionResult> {
  const parsed = holdSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'invalid' }
  const v = parsed.data
  const ctx = await getCtx()
  if (!ctx?.tenantId) return { ok: false, error: 'not_found' }
  if (v.kind === 'loan') {
    const { data: tenant } = await ctx.supabase.from('tenants').select('has_pawn').eq('id', ctx.tenantId).maybeSingle()
    if (!tenant?.has_pawn) return { ok: false, error: 'not_found' }
  }
  const { userId } = await requirePermission(ctx.tenantId, HOLD_PERMISSION[v.kind])

  const admin = createAdminClient()
  const { data, error } = await admin.rpc('auto_message_hold_set', {
    p_tenant_id: ctx.tenantId,
    p_kind: v.kind,
    p_target_id: v.id,
    p_on: v.stop,
    p_reason: (v.reason || null) as unknown as string,
    p_actor: userId,
  })
  if (error) {
    return { ok: false, error: error.message.includes('hold_target_not_found') ? 'not_found' : 'failed' }
  }
  if (data) {
    await logAudit({
      tenantId: ctx.tenantId,
      userId,
      action: v.stop ? 'auto_messages_stop' : 'auto_messages_resume',
      tableName: 'auto_message_holds',
      recordId: data,
      changes: { kind: v.kind, target_id: v.id, reason: v.reason || null },
    })
  }
  return { ok: true }
}

/** The picked customer's answer about texts (New pawn ticket asks it). */
export async function getTextConsentAction(customerId: unknown): Promise<TextConsentView | null> {
  const parsed = z.string().uuid().safeParse(customerId)
  if (!parsed.success) return null
  const ctx = await getCtx()
  if (!ctx?.tenantId) return null
  await requireStaff(ctx.tenantId)
  return loadTextConsent(ctx.tenantId, parsed.data)
}

const consentSchema = z.object({
  customerId: z.string().uuid(),
  consent: z.enum(['yes', 'no']),
  source: z.enum(CONSENT_SOURCES),
  note: z.string().trim().max(500).optional(),
})

export async function setTextConsentAction(input: unknown): Promise<MessageActionResult> {
  const parsed = consentSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'invalid' }
  const v = parsed.data
  const ctx = await getCtx()
  if (!ctx?.tenantId) return { ok: false, error: 'not_found' }
  const { userId } = await requirePermission(ctx.tenantId, TEXT_CONSENT_PERMISSION)

  const admin = createAdminClient()
  const { data, error } = await admin.rpc('customer_text_consent_set', {
    p_tenant_id: ctx.tenantId,
    p_customer_id: v.customerId,
    p_consent: v.consent,
    p_source: v.source,
    p_note: (v.note || null) as unknown as string,
    p_actor: userId,
  })
  if (error) {
    if (error.message.includes('text_consent_no_phone')) return { ok: false, error: 'no_phone' }
    if (error.message.includes('customer_not_found')) return { ok: false, error: 'not_found' }
    return { ok: false, error: 'failed' }
  }
  await logAudit({
    tenantId: ctx.tenantId,
    userId,
    action: 'text_consent_set',
    tableName: 'customers',
    recordId: v.customerId,
    changes: { consent: v.consent, source: v.source, event_id: data, note: v.note || null },
  })
  return { ok: true }
}
