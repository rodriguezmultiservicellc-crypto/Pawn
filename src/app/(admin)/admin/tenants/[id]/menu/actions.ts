'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireSuperAdmin } from '@/lib/supabase/guards'
import { logAudit } from '@/lib/audit'
import { cleanHiddenLinks } from '@/lib/nav/menu-links'
import { cleanMenuLayout } from '@/lib/nav/menu-layout'
import type { MenuSaveResult } from '@/components/admin/MenuEditor'
import type { Json } from '@/types/database'
import { cleanHiddenCards } from '@/lib/settings/hub-cards'
import { cleanMenuStyle, resolveMenuStyle } from '@/lib/nav/menu-style'
import type { MenuStyleSaveResult } from '@/components/admin/MenuStyleEditor'
import type { CardsSaveResult } from '@/components/admin/SettingsCardsEditor'

/**
 * A store's side menu (patches/0178-0180, Admin > Tenants > Menu).
 * Superadmin only. Display only — never a permission.
 */

/** Save the store's OWN menu: hidden links + layout, both cleaned again here. */
export async function saveTenantMenuAction(tenantId: string, hiddenLinks: unknown, layoutIn: unknown): Promise<MenuSaveResult> {
  const { admin, userId } = await requireSuperAdmin()
  if (!z.uuid().safeParse(tenantId).success || !Array.isArray(hiddenLinks)) return { ok: false, error: 'invalid' }
  const hidden = cleanHiddenLinks(hiddenLinks)
  const layout = cleanMenuLayout(layoutIn)

  const { data: before, error: readError } = await admin
    .from('tenants')
    .select('id, menu_hidden_links, menu_layout, store_type_id')
    .eq('id', tenantId)
    .maybeSingle()
  if (readError) {
    console.error('[admin.tenant-menu] read failed', readError.message)
    return { ok: false, error: 'failed' }
  }
  if (!before) return { ok: false, error: 'not_found' }
  // A store with a type shows the type's menu; its own is edited only once
  // it is off the type (the page offers no editor then).
  if (before.store_type_id) return { ok: false, error: 'invalid' }

  const { data: saved, error } = await admin
    .from('tenants')
    .update({ menu_hidden_links: hidden, menu_layout: layout as unknown as Json })
    .eq('id', tenantId)
    .select('id')
  if (error || !saved?.length) {
    console.error('[admin.tenant-menu] save failed', error?.message ?? 'no row changed')
    return { ok: false, error: 'failed' }
  }

  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'tenants',
    recordId: tenantId,
    changes: {
      menu_hidden_links: { from: before.menu_hidden_links ?? [], to: hidden },
      menu_layout: { from: before.menu_layout ?? null, to: layout },
    },
  })

  revalidatePath(`/admin/tenants/${tenantId}/menu`)
  // The staff sidebar is drawn by the layout of every staff page.
  revalidatePath('/', 'layout')
  return { ok: true, hidden, layout }
}

export type SetStoreTypeResult =
  | { ok: true; leftType: string | null }
  | { ok: false; error: 'invalid' | 'not_found' | 'failed' | 'type_not_found' }

/**
 * Give the store a type (its menu becomes the type's, live), or take it off
 * (`null`): the store then keeps a COPY of the type's menu as its own, so
 * nothing on screen jumps.
 */
export async function setTenantStoreTypeAction(tenantId: string, storeTypeId: string | null): Promise<SetStoreTypeResult> {
  const { admin, userId } = await requireSuperAdmin()
  if (!z.uuid().safeParse(tenantId).success) return { ok: false, error: 'invalid' }
  if (storeTypeId !== null && !z.uuid().safeParse(storeTypeId).success) return { ok: false, error: 'invalid' }

  const { data: tenant, error: readError } = await admin
    .from('tenants')
    .select('id, store_type_id, store_type_follows_plan')
    .eq('id', tenantId)
    .maybeSingle()
  if (readError) {
    console.error('[admin.tenant-type] read failed', readError.message)
    return { ok: false, error: 'failed' }
  }
  if (!tenant) return { ok: false, error: 'not_found' }
  if (tenant.store_type_id === storeTypeId && !tenant.store_type_follows_plan) return { ok: true, leftType: null }

  // Picked by hand: the store stops following its plan's type (patches/0292).
  let update: {
    store_type_follows_plan: boolean
    store_type_id: string | null
    menu_hidden_links?: string[]
    menu_layout?: Json
    settings_hidden_cards?: string[]
    menu_style?: Json | null
  } = {
    store_type_follows_plan: false,
    store_type_id: storeTypeId,
  }
  let leftType: string | null = null

  if (storeTypeId) {
    const { data: type } = await admin
      .from('store_types')
      .select('id')
      .eq('id', storeTypeId)
      .is('deleted_at', null)
      .maybeSingle()
    if (!type) return { ok: false, error: 'type_not_found' }
  } else if (tenant.store_type_id) {
    // Leaving a type: keep its menu (and Settings cards) as the store's own.
    const { data: old, error: typeError } = await admin
      .from('store_types')
      .select('name, menu_hidden_links, menu_layout, settings_hidden_cards, menu_style')
      .eq('id', tenant.store_type_id)
      .maybeSingle()
    if (typeError) {
      console.error('[admin.tenant-type] type read failed', typeError.message)
      return { ok: false, error: 'failed' }
    }
    if (old) {
      leftType = old.name
      update = {
        store_type_follows_plan: false,
        store_type_id: null,
        menu_hidden_links: cleanHiddenLinks(old.menu_hidden_links),
        menu_layout: cleanMenuLayout(old.menu_layout) as unknown as Json,
        // …and its Settings page cards (patches/0230).
        settings_hidden_cards: cleanHiddenCards(old.settings_hidden_cards),
        // …and its menu colors + font (patches/0231).
        menu_style: old.menu_style ?? null,
      }
    }
  }

  const { data: saved, error } = await admin.from('tenants').update(update).eq('id', tenantId).select('id')
  if (error || !saved?.length) {
    console.error('[admin.tenant-type] save failed', error?.message ?? 'no row changed')
    return { ok: false, error: 'failed' }
  }

  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'tenants',
    recordId: tenantId,
    changes: {
      store_type_id: { from: tenant.store_type_id, to: storeTypeId },
      store_type_follows_plan: { from: tenant.store_type_follows_plan, to: false },
      ...(leftType ? { menu_copied_from_type: leftType } : {}),
    },
  })

  revalidatePath(`/admin/tenants/${tenantId}/menu`)
  revalidatePath('/admin/store-types')
  revalidatePath('/', 'layout')
  return { ok: true, leftType }
}

/**
 * "Follow its plan" (patches/0292): the store's type becomes its plan's store
 * type and moves with every plan change, through tenant_apply_plan_store_type
 * (the one writer). A store with no subscription keeps its type until it has one.
 */
export async function followPlanStoreTypeAction(tenantId: string): Promise<SetStoreTypeResult> {
  const { admin, userId } = await requireSuperAdmin()
  if (!z.uuid().safeParse(tenantId).success) return { ok: false, error: 'invalid' }
  const { data: before, error: readError } = await admin
    .from('tenants')
    .select('id, store_type_id, store_type_follows_plan')
    .eq('id', tenantId)
    .maybeSingle()
  if (readError) {
    console.error('[admin.tenant-type] read failed', readError.message)
    return { ok: false, error: 'failed' }
  }
  if (!before) return { ok: false, error: 'not_found' }
  const { error } = await admin.from('tenants').update({ store_type_follows_plan: true }).eq('id', tenantId)
  if (error) {
    console.error('[admin.tenant-type] follow plan failed', error.message)
    return { ok: false, error: 'failed' }
  }
  const { error: applyErr } = await admin.rpc('tenant_apply_plan_store_type', { p_tenant: tenantId })
  if (applyErr) {
    console.error('[admin.tenant-type] apply plan type failed', applyErr.message)
    return { ok: false, error: 'failed' }
  }
  const { data: after } = await admin.from('tenants').select('store_type_id').eq('id', tenantId).maybeSingle()
  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'tenants',
    recordId: tenantId,
    changes: {
      store_type_follows_plan: { from: before.store_type_follows_plan, to: true },
      store_type_id: { from: before.store_type_id, to: after?.store_type_id ?? null },
    },
  })
  revalidatePath(`/admin/tenants/${tenantId}`)
  revalidatePath(`/admin/tenants/${tenantId}/menu`)
  revalidatePath('/admin/store-types')
  revalidatePath('/', 'layout')
  return { ok: true, leftType: null }
}

/** Save the store's OWN Settings page cards (patches/0230). Display only. */
export async function saveTenantSettingsCardsAction(tenantId: string, hiddenCards: unknown): Promise<CardsSaveResult> {
  const { admin, userId } = await requireSuperAdmin()
  if (!z.uuid().safeParse(tenantId).success || !Array.isArray(hiddenCards)) return { ok: false, error: 'invalid' }
  const hidden = cleanHiddenCards(hiddenCards)

  const { data: before, error: readError } = await admin
    .from('tenants')
    .select('id, settings_hidden_cards, store_type_id')
    .eq('id', tenantId)
    .maybeSingle()
  if (readError) {
    console.error('[admin.tenant-cards] read failed', readError.message)
    return { ok: false, error: 'failed' }
  }
  if (!before) return { ok: false, error: 'not_found' }
  // A store with a type shows the type's cards (edited on the type).
  if (before.store_type_id) return { ok: false, error: 'invalid' }

  const { data: saved, error } = await admin
    .from('tenants')
    .update({ settings_hidden_cards: hidden })
    .eq('id', tenantId)
    .select('id')
  if (error || !saved?.length) {
    console.error('[admin.tenant-cards] save failed', error?.message ?? 'no row changed')
    return { ok: false, error: 'failed' }
  }
  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'tenants',
    recordId: tenantId,
    changes: { settings_hidden_cards: { from: before.settings_hidden_cards ?? [], to: hidden } },
  })
  revalidatePath(`/admin/tenants/${tenantId}/menu`)
  revalidatePath('/settings')
  return { ok: true, hidden }
}

/** Save the store's OWN menu colors + font (patches/0231). Display only. */
export async function saveTenantMenuStyleAction(tenantId: string, styleIn: unknown): Promise<MenuStyleSaveResult> {
  const { admin, userId } = await requireSuperAdmin()
  if (!z.uuid().safeParse(tenantId).success) return { ok: false, error: 'invalid' }
  const clean = cleanMenuStyle(styleIn)
  if (!clean.ok) return { ok: false, error: clean.problems[0] === 'invalid' ? 'invalid' : 'unreadable' }

  const { data: before, error: readError } = await admin
    .from('tenants')
    .select('id, menu_style, store_type_id')
    .eq('id', tenantId)
    .maybeSingle()
  if (readError) {
    console.error('[admin.tenant-style] read failed', readError.message)
    return { ok: false, error: 'failed' }
  }
  if (!before) return { ok: false, error: 'not_found' }
  // A store with a type shows the type's style (edited on the type).
  if (before.store_type_id) return { ok: false, error: 'invalid' }

  const { data: saved, error } = await admin
    .from('tenants')
    .update({ menu_style: clean.value as unknown as Json })
    .eq('id', tenantId)
    .select('id')
  if (error || !saved?.length) {
    console.error('[admin.tenant-style] save failed', error?.message ?? 'no row changed')
    return { ok: false, error: 'failed' }
  }
  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'tenants',
    recordId: tenantId,
    changes: { menu_style: { from: before.menu_style ?? null, to: clean.value } },
  })
  revalidatePath(`/admin/tenants/${tenantId}/menu`)
  revalidatePath('/', 'layout')
  return { ok: true, style: resolveMenuStyle(clean.value) }
}
