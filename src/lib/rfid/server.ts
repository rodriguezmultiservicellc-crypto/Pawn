/**
 * RFID tags — server reads and the calls into patches/0261's functions.
 *
 * rfid_tags has RLS on with NO policy: everything here uses the service role,
 * so every caller MUST check the person first (requireStaff for a lookup,
 * requirePermission('inventory.rfid_tags') for a change) and pass the guarded
 * tenant.
 */

import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { rfidErrorOf, type ItemTag, type RetireReason, type RfidError } from './tags'

/** settings.rfid_enabled — read with the service role (rule 53: a clerk cannot read settings). */
export async function isRfidEnabled(tenantId: string): Promise<boolean> {
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('settings')
    .select('rfid_enabled')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (error) {
    console.error('[rfid.enabled]', error.message)
    return false
  }
  return data?.rfid_enabled === true
}

export type TagResolution = {
  input: string
  epc: string
  tagId: string | null
  status: 'active' | 'retired' | 'lost' | 'unknown'
  retireReason: RetireReason | null
  inventoryItemId: string | null
  collateralItemId: string | null
  loanId: string | null
  code: string | null
}

/** What each code is as a tag (rfid_resolve). A failed read throws — never "unknown". */
export async function resolveTags(tenantId: string, codes: string[]): Promise<TagResolution[]> {
  if (codes.length === 0) return []
  const admin = createAdminClient()
  const { data, error } = await admin.rpc('rfid_resolve', { p_tenant_id: tenantId, p_codes: codes.slice(0, 500) })
  if (error) throw new Error(`rfid_resolve: ${error.message}`)
  return (data ?? []).map((r) => ({
    input: r.o_input,
    epc: r.o_epc,
    tagId: r.o_tag_id,
    status: r.o_status as TagResolution['status'],
    retireReason: (r.o_retire_reason ?? null) as RetireReason | null,
    inventoryItemId: r.o_inventory_item_id,
    collateralItemId: r.o_collateral_item_id,
    loanId: r.o_loan_id,
    code: r.o_code,
  }))
}

type TagRow = {
  id: string
  epc: string
  status: string
  retire_reason: string | null
  linked_at: string
  retired_at: string | null
  inventory_item_id: string | null
  collateral_item_id: string | null
}

function toItemTag(r: TagRow): ItemTag {
  return {
    id: r.id,
    epc: r.epc,
    status: r.status as ItemTag['status'],
    retireReason: (r.retire_reason ?? null) as RetireReason | null,
    linkedAt: r.linked_at,
    retiredAt: r.retired_at,
  }
}

/** The ACTIVE tag of each piece / pledged item asked for (one per item at most). */
export async function loadActiveTags(
  tenantId: string,
  target: { inventoryItemIds?: string[]; collateralItemIds?: string[] },
): Promise<Map<string, ItemTag>> {
  const out = new Map<string, ItemTag>()
  const admin = createAdminClient()
  const cols = 'id, epc, status, retire_reason, linked_at, retired_at, inventory_item_id, collateral_item_id'
  const inv = target.inventoryItemIds ?? []
  const coll = target.collateralItemIds ?? []
  if (inv.length > 0) {
    const { data, error } = await admin
      .from('rfid_tags')
      .select(cols)
      .eq('tenant_id', tenantId)
      .eq('status', 'active')
      .in('inventory_item_id', inv.slice(0, 500))
    if (error) throw new Error(`rfid_tags (pieces): ${error.message}`)
    for (const r of data ?? []) if (r.inventory_item_id) out.set(r.inventory_item_id, toItemTag(r))
  }
  if (coll.length > 0) {
    const { data, error } = await admin
      .from('rfid_tags')
      .select(cols)
      .eq('tenant_id', tenantId)
      .eq('status', 'active')
      .in('collateral_item_id', coll.slice(0, 500))
    if (error) throw new Error(`rfid_tags (pledged items): ${error.message}`)
    for (const r of data ?? []) if (r.collateral_item_id) out.set(r.collateral_item_id, toItemTag(r))
  }
  return out
}

/** The tag that was active on a piece just before a link (to tell link from replace). */
export async function activeTagOf(
  tenantId: string,
  target: { inventoryItemId?: string | null; collateralItemId?: string | null },
): Promise<ItemTag | null> {
  const map = await loadActiveTags(tenantId, {
    inventoryItemIds: target.inventoryItemId ? [target.inventoryItemId] : [],
    collateralItemIds: target.collateralItemId ? [target.collateralItemId] : [],
  })
  return map.get(target.inventoryItemId ?? target.collateralItemId ?? '') ?? null
}

export type RfidWrite<T> = { ok: true; data: T } | { ok: false; error: RfidError; code?: string }

export async function rpcLinkTag(args: {
  tenantId: string
  userId: string
  epc: string
  inventoryItemId?: string | null
  collateralItemId?: string | null
}): Promise<RfidWrite<string>> {
  const admin = createAdminClient()
  const { data, error } = await admin.rpc('rfid_link_tag', {
    p_tenant_id: args.tenantId,
    p_user_id: args.userId,
    p_epc: args.epc,
    p_inventory_item_id: args.inventoryItemId ?? undefined,
    p_collateral_item_id: args.collateralItemId ?? undefined,
  })
  if (error || !data) {
    const e = rfidErrorOf(error?.message)
    if (e.error === 'rfid_failed') console.error('[rfid.link]', error?.message)
    return { ok: false, ...e }
  }
  return { ok: true, data: data as string }
}

export async function rpcRetireTag(args: {
  tenantId: string
  userId: string
  tagId: string
}): Promise<RfidWrite<null>> {
  const admin = createAdminClient()
  const { error } = await admin.rpc('rfid_retire_tag', {
    p_tenant_id: args.tenantId,
    p_user_id: args.userId,
    p_tag_id: args.tagId,
    p_reason: 'manual',
  })
  if (error) {
    const e = rfidErrorOf(error.message)
    if (e.error === 'rfid_failed') console.error('[rfid.retire]', error.message)
    return { ok: false, ...e }
  }
  return { ok: true, data: null }
}

/** One tag row of this store, by id (for Remove: what is being removed). */
export async function loadTag(tenantId: string, tagId: string): Promise<(ItemTag & { inventoryItemId: string | null; collateralItemId: string | null }) | null> {
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('rfid_tags')
    .select('id, epc, status, retire_reason, linked_at, retired_at, inventory_item_id, collateral_item_id')
    .eq('tenant_id', tenantId)
    .eq('id', tagId)
    .maybeSingle()
  if (error) throw new Error(`rfid_tags: ${error.message}`)
  if (!data) return null
  return { ...toItemTag(data), inventoryItemId: data.inventory_item_id, collateralItemId: data.collateral_item_id }
}
