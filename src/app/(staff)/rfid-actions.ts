'use server'

/**
 * RFID tags (patches/0261; CLAUDE.md rule 71): link, replace, remove, the
 * store's switch and the Settings test read. Only async functions are
 * exported from this file ('use server').
 *
 * Who: link / replace / remove = permission 'inventory.rfid_tags' (managers +
 * pawn clerks by default); the switch = owner / chain_admin. rfid_tags has no
 * policy: the service role writes after the check, through the database's
 * own functions.
 */

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { getCtx } from '@/lib/supabase/ctx'
import { requireOwner, requirePermission } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { tagIdOf } from '@/lib/labels/scan'
import { resolveScan, type ResolvedScan } from '@/lib/labels/resolve'
import { activeTagOf, isRfidEnabled, loadTag, resolveTags, rpcLinkTag, rpcRetireTag } from '@/lib/rfid/server'
import type { RetireReason, RfidError } from '@/lib/rfid/tags'

export type RfidActionResult =
  | { ok: true; tagId: string; replaced: boolean }
  | { ok: false; error: RfidError | 'not_signed_in'; code?: string }

const linkSchema = z
  .object({
    epc: z.string().max(80),
    inventoryItemId: z.string().uuid().nullable().optional(),
    collateralItemId: z.string().uuid().nullable().optional(),
  })
  .refine((v) => !!v.inventoryItemId !== !!v.collateralItemId)

/** Link the ONE tag that was read to a piece or a pledged item (replaces its old tag). */
export async function linkTagAction(input: {
  epc: string
  inventoryItemId?: string | null
  collateralItemId?: string | null
}): Promise<RfidActionResult> {
  const ctx = await getCtx()
  if (!ctx?.tenantId) return { ok: false, error: 'not_signed_in' }
  const tenantId = ctx.tenantId
  const { userId } = await requirePermission(tenantId, 'inventory.rfid_tags')

  const parsed = linkSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'rfid_bad_target' }
  const epc = tagIdOf(parsed.data.epc)
  if (!epc) return { ok: false, error: 'rfid_bad_epc' }
  if (!(await isRfidEnabled(tenantId))) return { ok: false, error: 'rfid_off' }

  const target = {
    inventoryItemId: parsed.data.inventoryItemId ?? null,
    collateralItemId: parsed.data.collateralItemId ?? null,
  }
  const before = await activeTagOf(tenantId, target)
  const res = await rpcLinkTag({ tenantId, userId, epc, ...target })
  if (!res.ok) return res

  const replaced = !!before && before.epc !== epc
  if (!before || before.epc !== epc) {
    await logAudit({
      tenantId,
      userId,
      action: replaced ? 'rfid_tag_replace' : 'rfid_tag_link',
      tableName: 'rfid_tags',
      recordId: res.data,
      changes: {
        epc,
        inventory_item_id: target.inventoryItemId,
        collateral_item_id: target.collateralItemId,
        ...(replaced ? { replaced_epc: before?.epc, replaced_tag_id: before?.id } : {}),
      },
    })
  }
  await revalidateTarget(tenantId, target)
  return { ok: true, tagId: res.data, replaced }
}

/** Remove a tag from its piece (Remove). */
export async function retireTagAction(tagId: string): Promise<{ ok: true } | { ok: false; error: RfidError | 'not_signed_in' }> {
  const ctx = await getCtx()
  if (!ctx?.tenantId) return { ok: false, error: 'not_signed_in' }
  const tenantId = ctx.tenantId
  const { userId } = await requirePermission(tenantId, 'inventory.rfid_tags')
  if (!z.string().uuid().safeParse(tagId).success) return { ok: false, error: 'rfid_tag_not_active' }

  const tag = await loadTag(tenantId, tagId)
  if (!tag || tag.status !== 'active') return { ok: false, error: 'rfid_tag_not_active' }
  const res = await rpcRetireTag({ tenantId, userId, tagId })
  if (!res.ok) return res
  await logAudit({
    tenantId,
    userId,
    action: 'rfid_tag_retire',
    tableName: 'rfid_tags',
    recordId: tagId,
    changes: {
      epc: tag.epc,
      reason: 'manual',
      inventory_item_id: tag.inventoryItemId,
      collateral_item_id: tag.collateralItemId,
    },
  })
  await revalidateTarget(tenantId, { inventoryItemId: tag.inventoryItemId, collateralItemId: tag.collateralItemId })
  return { ok: true }
}

async function revalidateTarget(
  tenantId: string,
  target: { inventoryItemId: string | null; collateralItemId: string | null },
): Promise<void> {
  if (target.inventoryItemId) {
    revalidatePath(`/inventory/${target.inventoryItemId}`)
    revalidatePath('/inventory')
  }
  if (target.collateralItemId) {
    const admin = createAdminClient()
    const { data } = await admin
      .from('loan_collateral_items')
      .select('loan_id')
      .eq('tenant_id', tenantId)
      .eq('id', target.collateralItemId)
      .maybeSingle()
    if (data?.loan_id) revalidatePath(`/pawn/${data.loan_id}`)
  }
}

export type TestReadResult =
  | { ok: false; error: 'not_signed_in' }
  | {
      ok: true
      typed: string
      /** The tag ID it reads as, or null when it is not 8–64 hex characters. */
      tagId: string | null
      status: 'active' | 'retired' | 'lost' | 'unknown' | null
      retireReason: RetireReason | null
      /** What it opens (a linked tag's piece / pledged item). */
      hit: ResolvedScan | null
    }

/** Settings → Tags → RFID: what the reader typed, and whether it is a known tag. */
export async function testTagReadAction(raw: string): Promise<TestReadResult> {
  const ctx = await getCtx()
  if (!ctx?.tenantId) return { ok: false, error: 'not_signed_in' }
  const tenantId = ctx.tenantId
  const { supabase } = await requirePermission(tenantId, 'inventory.rfid_tags')
  const typed = String(raw ?? '').slice(0, 80)
  const tagId = tagIdOf(typed)
  if (!tagId) return { ok: true, typed, tagId: null, status: null, retireReason: null, hit: null }
  const [r] = await resolveTags(tenantId, [tagId])
  const hit = r?.status === 'active' ? await resolveScan(supabase, tenantId, tagId) : null
  return {
    ok: true,
    typed,
    tagId,
    status: r?.status ?? 'unknown',
    retireReason: r?.retireReason ?? null,
    hit: hit && hit.kind !== 'none' ? hit : null,
  }
}

/** The store's RFID switch (owner / chain_admin). Off hides the controls, never a link. */
export async function setRfidEnabledAction(on: boolean): Promise<{ ok: boolean }> {
  const ctx = await getCtx()
  if (!ctx?.tenantId) return { ok: false }
  const tenantId = ctx.tenantId
  const { userId } = await requireOwner(tenantId)
  const admin = createAdminClient()
  const was = await isRfidEnabled(tenantId)
  const { error } = await admin
    .from('settings')
    .upsert({ tenant_id: tenantId, rfid_enabled: on === true }, { onConflict: 'tenant_id' })
  if (error) {
    console.error('[rfid.setting]', error.message)
    return { ok: false }
  }
  if (was !== (on === true)) {
    await logAudit({
      tenantId,
      userId,
      action: 'rfid_setting',
      tableName: 'settings',
      recordId: tenantId,
      changes: { rfid_enabled: { from: was, to: on === true } },
    })
  }
  revalidatePath('/settings/tags')
  revalidatePath('/inventory')
  return { ok: true }
}
