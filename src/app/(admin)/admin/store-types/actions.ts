'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireSuperAdmin } from '@/lib/supabase/guards'
import { logAudit, logPlatformAudit } from '@/lib/audit'
import { cleanHiddenLinks } from '@/lib/nav/menu-links'
import { cleanMenuLayout } from '@/lib/nav/menu-layout'
import type { MenuSaveResult } from '@/components/admin/MenuEditor'
import type { Json } from '@/types/database'
import { cleanHiddenCards } from '@/lib/settings/hub-cards'
import { cleanMenuStyle, resolveMenuStyle } from '@/lib/nav/menu-style'
import type { MenuStyleSaveResult } from '@/components/admin/MenuStyleEditor'
import type { CardsSaveResult } from '@/components/admin/SettingsCardsEditor'

/**
 * Store types (patches/0180, Admin > Store types). Platform data:
 * superadmin only, service role after requireSuperAdmin(). A type's menu
 * is what every store of that type shows — display only, never a
 * permission.
 */

export type StoreTypeResult =
  | { ok: true; id: string }
  | { ok: false; error: 'invalid' | 'duplicate' | 'not_found' | 'in_use' | 'failed' }

const nameSchema = z.string().trim().min(1).max(60)
const descriptionSchema = z.string().trim().max(300)

function cleanDescription(input: unknown): string | null | undefined {
  if (input === null || input === undefined || input === '') return null
  const r = descriptionSchema.safeParse(input)
  if (!r.success) return undefined
  return r.data || null
}

export async function createStoreTypeAction(nameIn: unknown, descriptionIn: unknown): Promise<StoreTypeResult> {
  const { admin, userId } = await requireSuperAdmin()
  const name = nameSchema.safeParse(nameIn)
  const description = cleanDescription(descriptionIn)
  if (!name.success || description === undefined) return { ok: false, error: 'invalid' }

  const { data, error } = await admin
    .from('store_types')
    .insert({ name: name.data, description, created_by: userId })
    .select('id')
    .single()
  if (error) {
    if (error.code === '23505') return { ok: false, error: 'duplicate' }
    console.error('[admin.store-types] create failed', error.message)
    return { ok: false, error: 'failed' }
  }
  revalidatePath('/admin/store-types')
  return { ok: true, id: data.id }
}

export async function updateStoreTypeAction(id: string, nameIn: unknown, descriptionIn: unknown): Promise<StoreTypeResult> {
  const { admin } = await requireSuperAdmin()
  const name = nameSchema.safeParse(nameIn)
  const description = cleanDescription(descriptionIn)
  if (!z.uuid().safeParse(id).success || !name.success || description === undefined) return { ok: false, error: 'invalid' }

  const { data, error } = await admin
    .from('store_types')
    .update({ name: name.data, description })
    .eq('id', id)
    .is('deleted_at', null)
    .select('id')
  if (error) {
    if (error.code === '23505') return { ok: false, error: 'duplicate' }
    console.error('[admin.store-types] update failed', error.message)
    return { ok: false, error: 'failed' }
  }
  if (!data?.length) return { ok: false, error: 'not_found' }
  revalidatePath('/admin/store-types')
  revalidatePath(`/admin/store-types/${id}`)
  return { ok: true, id }
}

/**
 * Which store type a Sol plan's stores show (patches/0292). `null` = none.
 * The database trigger moves every store that follows its plan at once.
 */
export async function setPlanStoreTypeAction(planId: string, typeId: string | null): Promise<{ ok: boolean }> {
  const { admin, userId } = await requireSuperAdmin()
  if (!z.uuid().safeParse(planId).success || (typeId !== null && !z.uuid().safeParse(typeId).success)) return { ok: false }
  if (typeId) {
    const { data: type } = await admin.from('store_types').select('id').eq('id', typeId).is('deleted_at', null).maybeSingle()
    if (!type) return { ok: false }
  }
  const { data: before, error: readErr } = await admin.from('subscription_plans').select('code, store_type_id').eq('id', planId).maybeSingle()
  if (readErr || !before) return { ok: false }
  const { error } = await admin.from('subscription_plans').update({ store_type_id: typeId }).eq('id', planId)
  if (error) {
    console.error('[admin.store-types] plan type failed', error.message)
    return { ok: false }
  }
  await logPlatformAudit({
    userId,
    action: 'plan_store_type',
    tableName: 'subscription_plans',
    changes: { plan: before.code, from: before.store_type_id, to: typeId },
  })
  revalidatePath('/admin/store-types')
  revalidatePath('/', 'layout')
  return { ok: true }
}

/** Soft delete. Refused while any store has the type (move them off first). */
export async function deleteStoreTypeAction(id: string): Promise<StoreTypeResult> {
  const { admin } = await requireSuperAdmin()
  if (!z.uuid().safeParse(id).success) return { ok: false, error: 'invalid' }

  const { count, error: countError } = await admin
    .from('tenants')
    .select('id', { count: 'exact', head: true })
    .eq('store_type_id', id)
  if (countError) {
    console.error('[admin.store-types] usage read failed', countError.message)
    return { ok: false, error: 'failed' }
  }
  if ((count ?? 0) > 0) return { ok: false, error: 'in_use' }
  // …or while a Sol plan uses it (patches/0292): untick the plan first.
  const { count: plans, error: planErr } = await admin
    .from('subscription_plans')
    .select('id', { count: 'exact', head: true })
    .eq('store_type_id', id)
  if (planErr) {
    console.error('[admin.store-types] plan usage read failed', planErr.message)
    return { ok: false, error: 'failed' }
  }
  if ((plans ?? 0) > 0) return { ok: false, error: 'in_use' }

  const { data, error } = await admin
    .from('store_types')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', id)
    .is('deleted_at', null)
    .select('id')
  if (error) {
    console.error('[admin.store-types] delete failed', error.message)
    return { ok: false, error: 'failed' }
  }
  if (!data?.length) return { ok: false, error: 'not_found' }
  revalidatePath('/admin/store-types')
  return { ok: true, id }
}

/** Save a type's menu. Every store of the type shows it from its next page. */
export async function saveStoreTypeMenuAction(id: string, hiddenLinks: unknown, layoutIn: unknown): Promise<MenuSaveResult> {
  const { admin, userId } = await requireSuperAdmin()
  if (!z.uuid().safeParse(id).success || !Array.isArray(hiddenLinks)) return { ok: false, error: 'invalid' }
  const hidden = cleanHiddenLinks(hiddenLinks)
  const layout = cleanMenuLayout(layoutIn)

  const { data: before, error: readError } = await admin
    .from('store_types')
    .select('id, name, menu_hidden_links, menu_layout')
    .eq('id', id)
    .is('deleted_at', null)
    .maybeSingle()
  if (readError) {
    console.error('[admin.store-types] read failed', readError.message)
    return { ok: false, error: 'failed' }
  }
  if (!before) return { ok: false, error: 'not_found' }

  const { data: saved, error } = await admin
    .from('store_types')
    .update({ menu_hidden_links: hidden, menu_layout: layout as unknown as Json })
    .eq('id', id)
    .select('id')
  if (error || !saved?.length) {
    console.error('[admin.store-types] menu save failed', error?.message ?? 'no row changed')
    return { ok: false, error: 'failed' }
  }

  // What those stores see changed: one audit row on each.
  const { data: stores } = await admin.from('tenants').select('id').eq('store_type_id', id)
  await Promise.all(
    (stores ?? []).map((s) =>
      logAudit({
        tenantId: s.id,
        userId,
        action: 'update',
        tableName: 'store_types',
        recordId: id,
        changes: {
          store_type: before.name,
          menu_hidden_links: { from: before.menu_hidden_links ?? [], to: hidden },
          menu_layout: { from: before.menu_layout ?? null, to: layout },
        },
      }),
    ),
  )

  revalidatePath(`/admin/store-types/${id}`)
  revalidatePath('/', 'layout')
  return { ok: true, hidden, layout }
}

/** The Settings page cards every store of the type shows (patches/0230). */
export async function saveStoreTypeSettingsCardsAction(id: string, hiddenCards: unknown): Promise<CardsSaveResult> {
  const { admin, userId } = await requireSuperAdmin()
  if (!z.uuid().safeParse(id).success || !Array.isArray(hiddenCards)) return { ok: false, error: 'invalid' }
  const hidden = cleanHiddenCards(hiddenCards)

  const { data: before, error: readError } = await admin
    .from('store_types')
    .select('id, name, settings_hidden_cards')
    .eq('id', id)
    .is('deleted_at', null)
    .maybeSingle()
  if (readError) {
    console.error('[admin.store-types] cards read failed', readError.message)
    return { ok: false, error: 'failed' }
  }
  if (!before) return { ok: false, error: 'not_found' }

  const { data: saved, error } = await admin
    .from('store_types')
    .update({ settings_hidden_cards: hidden })
    .eq('id', id)
    .select('id')
  if (error || !saved?.length) {
    console.error('[admin.store-types] cards save failed', error?.message ?? 'no row changed')
    return { ok: false, error: 'failed' }
  }

  const { data: stores } = await admin.from('tenants').select('id').eq('store_type_id', id)
  await Promise.all(
    (stores ?? []).map((s) =>
      logAudit({
        tenantId: s.id,
        userId,
        action: 'update',
        tableName: 'store_types',
        recordId: id,
        changes: {
          store_type: before.name,
          settings_hidden_cards: { from: before.settings_hidden_cards ?? [], to: hidden },
        },
      }),
    ),
  )
  revalidatePath(`/admin/store-types/${id}`)
  revalidatePath('/settings')
  return { ok: true, hidden }
}

/** The menu colors + font every store of the type shows (patches/0231). */
export async function saveStoreTypeMenuStyleAction(id: string, styleIn: unknown): Promise<MenuStyleSaveResult> {
  const { admin, userId } = await requireSuperAdmin()
  if (!z.uuid().safeParse(id).success) return { ok: false, error: 'invalid' }
  const clean = cleanMenuStyle(styleIn)
  if (!clean.ok) return { ok: false, error: clean.problems[0] === 'invalid' ? 'invalid' : 'unreadable' }

  const { data: before, error: readError } = await admin
    .from('store_types')
    .select('id, name, menu_style')
    .eq('id', id)
    .is('deleted_at', null)
    .maybeSingle()
  if (readError) {
    console.error('[admin.store-types] style read failed', readError.message)
    return { ok: false, error: 'failed' }
  }
  if (!before) return { ok: false, error: 'not_found' }

  const { data: saved, error } = await admin
    .from('store_types')
    .update({ menu_style: clean.value as unknown as Json })
    .eq('id', id)
    .select('id')
  if (error || !saved?.length) {
    console.error('[admin.store-types] style save failed', error?.message ?? 'no row changed')
    return { ok: false, error: 'failed' }
  }
  const { data: stores } = await admin.from('tenants').select('id').eq('store_type_id', id)
  await Promise.all(
    (stores ?? []).map((s) =>
      logAudit({
        tenantId: s.id,
        userId,
        action: 'update',
        tableName: 'store_types',
        recordId: id,
        changes: { store_type: before.name, menu_style: { from: before.menu_style ?? null, to: clean.value } },
      }),
    ),
  )
  revalidatePath(`/admin/store-types/${id}`)
  revalidatePath('/', 'layout')
  return { ok: true, style: resolveMenuStyle(clean.value) }
}
