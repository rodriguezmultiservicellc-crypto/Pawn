'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireSuperAdmin } from '@/lib/supabase/guards'
import { logAudit } from '@/lib/audit'
import { cleanAssistantConfig } from '@/lib/assistant/config'
import { saveAssistantConfig } from '@/lib/assistant/server'

/**
 * Admin > Assistant (patches/0235, CLAUDE.md rule 67). Superadmin only; the
 * tables have RLS on with no policy, so the service role AFTER
 * requireSuperAdmin(). Knowledge is removed with deleted_at, never deleted.
 */

export type AssistantAdminResult = { ok: true } | { ok: false; error: 'invalid' | 'not_found' | 'failed' }

const refresh = () => revalidatePath('/admin/assistant')

/** The model, the daily cap per store and how much of a chat is remembered. */
export async function saveAssistantConfigAction(input: unknown): Promise<AssistantAdminResult> {
  const { userId } = await requireSuperAdmin()
  const config = cleanAssistantConfig(input)
  if (!config) return { ok: false, error: 'invalid' }
  if (!(await saveAssistantConfig(config, userId))) return { ok: false, error: 'failed' }
  refresh()
  return { ok: true }
}

/** Turn the assistant on or off for one store (every answer costs money). */
export async function setStoreAssistantAction(tenantId: string, on: boolean): Promise<AssistantAdminResult> {
  const { admin, userId } = await requireSuperAdmin()
  if (!z.uuid().safeParse(tenantId).success || typeof on !== 'boolean') return { ok: false, error: 'invalid' }
  const { data, error } = await admin
    .from('tenants')
    .update({ has_assistant: on, updated_at: new Date().toISOString() })
    .eq('id', tenantId)
    .is('deleted_at', null)
    .select('id')
    .maybeSingle()
  if (error) {
    console.error('[admin.assistant] store switch', error.message)
    return { ok: false, error: 'failed' }
  }
  if (!data) return { ok: false, error: 'not_found' }
  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'tenants',
    recordId: tenantId,
    changes: { via: 'admin', has_assistant: on },
  })
  refresh()
  return { ok: true }
}

/** "I looked at this one": it leaves the review list (the answer stays). */
export async function markAssistantReviewedAction(messageId: string): Promise<AssistantAdminResult> {
  const { admin, userId } = await requireSuperAdmin()
  if (!z.uuid().safeParse(messageId).success) return { ok: false, error: 'invalid' }
  const { error } = await admin
    .from('assistant_messages')
    .update({ reviewed_at: new Date().toISOString(), reviewed_by: userId })
    .eq('id', messageId)
    .eq('role', 'assistant')
  if (error) {
    console.error('[admin.assistant] reviewed', error.message)
    return { ok: false, error: 'failed' }
  }
  refresh()
  return { ok: true }
}

const knowledgeSchema = z.object({
  title: z.string().trim().min(1).max(160),
  body: z.string().trim().min(1).max(6000),
  is_active: z.boolean(),
  sort_order: z.number().int().min(0).max(9999),
})

/** Add (id null) or change one piece of extra knowledge. */
export async function saveAssistantKnowledgeAction(id: string | null, input: unknown): Promise<AssistantAdminResult> {
  const { admin, userId } = await requireSuperAdmin()
  const parsed = knowledgeSchema.safeParse(input)
  if (!parsed.success || (id !== null && !z.uuid().safeParse(id).success)) return { ok: false, error: 'invalid' }
  if (id === null) {
    const { error } = await admin.from('assistant_kb_entries').insert({ ...parsed.data, created_by: userId })
    if (error) {
      console.error('[admin.assistant] knowledge add', error.message)
      return { ok: false, error: 'failed' }
    }
  } else {
    const { data, error } = await admin
      .from('assistant_kb_entries')
      .update(parsed.data)
      .eq('id', id)
      .is('deleted_at', null)
      .select('id')
      .maybeSingle()
    if (error) {
      console.error('[admin.assistant] knowledge save', error.message)
      return { ok: false, error: 'failed' }
    }
    if (!data) return { ok: false, error: 'not_found' }
  }
  refresh()
  return { ok: true }
}

export async function removeAssistantKnowledgeAction(id: string): Promise<AssistantAdminResult> {
  const { admin } = await requireSuperAdmin()
  if (!z.uuid().safeParse(id).success) return { ok: false, error: 'invalid' }
  const { error } = await admin
    .from('assistant_kb_entries')
    .update({ deleted_at: new Date().toISOString(), is_active: false })
    .eq('id', id)
    .is('deleted_at', null)
  if (error) {
    console.error('[admin.assistant] knowledge remove', error.message)
    return { ok: false, error: 'failed' }
  }
  refresh()
  return { ok: true }
}
