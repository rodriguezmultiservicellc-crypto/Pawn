'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requireOwner } from '@/lib/supabase/guards'
import {
  checkOwnAddress,
  removeOwnAddress,
  saveOwnAddress,
  type OwnAddressError,
} from '@/lib/portal/own-domain-server'

/**
 * Settings → Customer portal: the shop's own portal address (patches/0273,
 * Chain / complimentary websites). Owner / chain_admin only — an address of
 * the whole store, like the Websites page; not a permission key (rule 56).
 * The plan check is inside saveOwnAddress (loadPortalAccess); removing and
 * checking are never refused for the plan.
 */

export type OwnAddressActionResult =
  | { ok: true; status?: 'pending' | 'live' }
  | { ok: false; error: OwnAddressError; detail?: string }

async function ownerCtx() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const { userId } = await requireOwner(ctx.tenantId)
  return { tenantId: ctx.tenantId, userId }
}

export async function saveOwnAddressAction(host: string): Promise<OwnAddressActionResult> {
  const { tenantId, userId } = await ownerCtx()
  try {
    const r = await saveOwnAddress({ tenantId, userId, raw: String(host ?? '').slice(0, 300) })
    revalidatePath('/settings/customer-portal')
    return r
  } catch (e) {
    console.error('[portal.domain] save', e instanceof Error ? e.message : e)
    return { ok: false, error: 'failed' }
  }
}

export async function checkOwnAddressAction(): Promise<OwnAddressActionResult> {
  const { tenantId, userId } = await ownerCtx()
  try {
    const r = await checkOwnAddress({ tenantId, userId })
    revalidatePath('/settings/customer-portal')
    return r
  } catch (e) {
    console.error('[portal.domain] check', e instanceof Error ? e.message : e)
    return { ok: false, error: 'failed' }
  }
}

export async function removeOwnAddressAction(): Promise<OwnAddressActionResult> {
  const { tenantId, userId } = await ownerCtx()
  try {
    const r = await removeOwnAddress({ tenantId, userId })
    revalidatePath('/settings/customer-portal')
    return r
  } catch (e) {
    console.error('[portal.domain] remove', e instanceof Error ? e.message : e)
    return { ok: false, error: 'failed' }
  }
}
