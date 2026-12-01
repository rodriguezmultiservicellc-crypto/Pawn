'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { getCtx } from '@/lib/supabase/ctx'
import { requireRoleInTenant } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { dispatchMessage } from '@/lib/comms/dispatch'
import { layawayTrackingUrl } from '@/lib/pos/layaway-public'
import { createPublicToken, ensurePublicToken, revokePublicTokens } from '@/lib/pawn/public-link-server'
import type { CustomerLinkResult } from '@/components/comms/CustomerLinkPanel'

/**
 * The customer page link of a layaway (/l/<token>, patches/0166) — the
 * layaway twin of the pawn ticket's link-actions. The roles that take layaway
 * payments; the link table has no staff policy, so it is written with the
 * service role AFTER the role check (rule 10). Made the first time it is
 * copied, opened or sent.
 */

const LAYAWAY_ROLES = ['owner', 'chain_admin', 'manager', 'pawn_clerk'] as const

async function resolveLayaway(idRaw: unknown) {
  const parsed = z.string().uuid().safeParse(idRaw)
  if (!parsed.success) return null
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const { data: tenant } = await ctx.supabase.from('tenants').select('has_retail').eq('id', ctx.tenantId).maybeSingle()
  if (!tenant?.has_retail) return null
  const { userId } = await requireRoleInTenant(ctx.tenantId, LAYAWAY_ROLES)
  const { data: lay } = await ctx.supabase
    .from('layaways')
    .select('id, tenant_id, customer_id, layaway_number')
    .eq('id', parsed.data)
    .eq('tenant_id', ctx.tenantId)
    .is('deleted_at', null)
    .maybeSingle()
  if (!lay) return null
  return { lay, userId, tenantId: ctx.tenantId }
}

/** The link, made now if the layaway has none (Copy / Open). */
export async function ensureLayawayLinkAction(layawayId: string): Promise<CustomerLinkResult> {
  const scope = await resolveLayaway(layawayId)
  if (!scope) return { error: 'not_found' }
  const token = await ensurePublicToken(createAdminClient(), 'layaway', scope.tenantId, scope.lay.id, scope.userId)
  if (!token) return { error: 'failed' }
  revalidatePath(`/pos/layaways/${scope.lay.id}`)
  return { ok: true, link: layawayTrackingUrl(token) }
}

/** A new link; the old one stops working. */
export async function newLayawayLinkAction(layawayId: string): Promise<CustomerLinkResult> {
  const scope = await resolveLayaway(layawayId)
  if (!scope) return { error: 'not_found' }
  const admin = createAdminClient()
  await revokePublicTokens(admin, 'layaway', scope.tenantId, scope.lay.id, scope.userId)
  const token = await createPublicToken(admin, 'layaway', scope.tenantId, scope.lay.id, scope.userId)
  if (!token) return { error: 'failed' }
  revalidatePath(`/pos/layaways/${scope.lay.id}`)
  return { ok: true, link: layawayTrackingUrl(token) }
}

/** The link stops working; none until a new one is made. */
export async function revokeLayawayLinkAction(layawayId: string): Promise<CustomerLinkResult> {
  const scope = await resolveLayaway(layawayId)
  if (!scope) return { error: 'not_found' }
  await revokePublicTokens(createAdminClient(), 'layaway', scope.tenantId, scope.lay.id, scope.userId)
  await logAudit({
    tenantId: scope.tenantId,
    userId: scope.userId,
    action: 'layaway_link_revoke',
    tableName: 'layaway_public_links',
    recordId: scope.lay.id,
  })
  revalidatePath(`/pos/layaways/${scope.lay.id}`)
  return { ok: true, link: null }
}

/** Text the link to the customer: the 'layaway_tracking_link' template
 *  through the shop's messaging (consent rules: rule 39). */
export async function sendLayawayLinkAction(layawayId: string): Promise<CustomerLinkResult> {
  const scope = await resolveLayaway(layawayId)
  if (!scope) return { error: 'not_found' }
  const { lay, tenantId, userId } = scope
  if (!lay.customer_id) return { error: 'customer_not_found' }
  const token = await ensurePublicToken(createAdminClient(), 'layaway', tenantId, lay.id, userId)
  const link = layawayTrackingUrl(token)
  if (!link) return { error: 'failed' }

  const res = await dispatchMessage({
    tenantId,
    customerId: lay.customer_id,
    kind: 'layaway_tracking_link',
    automatic: false,
    channelOverride: 'sms',
    vars: { layaway_number: lay.layaway_number ?? '', tracking_link: link },
    related: { layawayId: lay.id },
  })
  if (!res.ok) return { error: res.reason, link }

  await logAudit({
    tenantId,
    userId,
    action: 'layaway_link_send',
    tableName: 'layaway_public_links',
    recordId: lay.id,
    changes: { channel: res.channel, message_log_id: res.messageLogId },
  })
  revalidatePath(`/pos/layaways/${lay.id}`)
  return { ok: true, link }
}
