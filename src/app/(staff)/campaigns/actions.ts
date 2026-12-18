'use server'

import { revalidatePath } from 'next/cache'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import {
  controlCampaign,
  deleteDraft,
  leaveOut,
  saveAudience,
  saveDraft,
  startCampaign,
  type AudienceSave,
  type ControlError,
  type SaveResult,
  type StartError,
} from '@/lib/campaigns/server'
import type { CampaignStatus } from '@/lib/campaigns/model'
import { removeTemplate, saveTemplate, type TemplateSave } from '@/lib/campaigns/templates-server'

/**
 * Text campaigns (patches/0310, rule 83). Every action: the active store,
 * permission 'customers.text_campaigns', then the server module (service
 * role; the database functions refuse anything out of order).
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function gate(): Promise<{ tenantId: string; userId: string }> {
  const ctx = await getCtx()
  if (!ctx?.tenantId) throw new Error('no_tenant')
  const { userId } = await requirePermission(ctx.tenantId, 'customers.text_campaigns')
  return { tenantId: ctx.tenantId, userId }
}

function refresh(id?: string) {
  revalidatePath('/campaigns')
  if (id) revalidatePath(`/campaigns/${id}`)
}

export async function saveCampaignAction(id: string | null, input: { name: string; bodyEn: string; bodyEs: string }): Promise<SaveResult> {
  const { tenantId, userId } = await gate()
  if (id !== null && !UUID.test(id)) return { ok: false, error: 'failed' }
  const r = await saveDraft(tenantId, userId, id, input)
  if (r.ok) refresh(r.id)
  return r
}

export async function buildAudienceAction(id: string, filter: unknown): Promise<AudienceSave> {
  const { tenantId, userId } = await gate()
  if (!UUID.test(id)) return { ok: false, error: 'failed' }
  const r = await saveAudience(tenantId, userId, id, filter)
  if (r.ok) refresh(id)
  return r
}

export async function startCampaignAction(id: string, expectCost: string): Promise<{ ok: true } | { ok: false; error: StartError }> {
  const { tenantId, userId } = await gate()
  if (!UUID.test(id)) return { ok: false, error: 'failed' }
  const r = await startCampaign(tenantId, userId, id, expectCost)
  refresh(id)
  return r
}

export async function controlCampaignAction(
  id: string,
  action: 'pause' | 'resume' | 'stop',
  expect: CampaignStatus,
): Promise<{ ok: true; status: string } | { ok: false; error: ControlError }> {
  const { tenantId, userId } = await gate()
  if (!UUID.test(id) || !['pause', 'resume', 'stop'].includes(action)) return { ok: false, error: 'bad_action' }
  const r = await controlCampaign(tenantId, userId, id, action, expect)
  refresh(id)
  return r
}

export async function leaveOutAction(id: string, recipientId: string): Promise<{ ok: true } | { ok: false; error: 'not_draft' | 'failed' }> {
  const { tenantId, userId } = await gate()
  if (!UUID.test(id) || !UUID.test(recipientId)) return { ok: false, error: 'failed' }
  const r = await leaveOut(tenantId, userId, id, recipientId)
  if (r.ok) refresh()
  return r
}

export async function deleteCampaignAction(id: string): Promise<{ ok: true } | { ok: false; error: 'not_draft' | 'failed' }> {
  const { tenantId, userId } = await gate()
  if (!UUID.test(id)) return { ok: false, error: 'failed' }
  const r = await deleteDraft(tenantId, userId, id)
  if (r.ok) refresh()
  return r
}

/** Add or change one of the store's campaign templates (patches/0316). */
export async function saveTemplateAction(id: string | null, input: { name: string; bodyEn: string; bodyEs: string }): Promise<TemplateSave> {
  const { tenantId, userId } = await gate()
  if (id !== null && !UUID.test(id)) return { ok: false, error: 'failed' }
  const r = await saveTemplate(tenantId, userId, id, input)
  if (r.ok) revalidatePath('/campaigns/templates')
  return r
}

export async function removeTemplateAction(id: string): Promise<{ ok: true } | { ok: false; error: 'not_found' | 'failed' }> {
  const { tenantId, userId } = await gate()
  if (!UUID.test(id)) return { ok: false, error: 'failed' }
  const r = await removeTemplate(tenantId, userId, id)
  if (r.ok) revalidatePath('/campaigns/templates')
  return r
}
