'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requireOwner } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { CATALOG_VERSION, isBaseRole, type BaseRole } from '@/lib/permissions/catalog'
import { cleanPermissionList } from '@/lib/permissions/effective'
import { standardName } from '@/lib/permissions/roles-server'
import { cleanHiddenLinks } from '@/lib/nav/menu-links'

/**
 * Settings > Roles (patches/0191). Owner / chain_admin only — the same people
 * who manage the team. shop_roles is written with the service role after the
 * guard; the keys are cleaned against the catalog and the role's base first.
 */

export type RoleActionResult = { ok: true; choice?: string } | { ok: false; error: 'name' | 'duplicateName' | 'inUse' | 'notFound' | 'generic' }

async function scope() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const { userId } = await requireOwner(ctx.tenantId)
  return { tenantId: ctx.tenantId, userId }
}

export async function saveRoleAction(input: {
  /** 'base:<role>' (a standard role), 'shop:<uuid>', or 'new'. */
  choice: string
  name?: string
  description?: string
  /** Only for 'new'. */
  base?: string
  permissions: string[]
  /** Side-menu links this role hides (patches/0203). */
  menuHidden?: string[]
}): Promise<RoleActionResult> {
  const { tenantId, userId } = await scope()
  const admin = createAdminClient()
  const keys = Array.isArray(input.permissions) ? input.permissions.map(String) : []
  const menu_hidden_links = cleanHiddenLinks(input.menuHidden)

  // A standard role: save (or update) the shop's copy of it.
  if (input.choice.startsWith('base:')) {
    const base = input.choice.slice(5)
    if (!isBaseRole(base)) return { ok: false, error: 'generic' }
    const permissions = cleanPermissionList(keys, base)
    const { data: copy } = await admin
      .from('shop_roles')
      .select('id')
      .eq('tenant_id', tenantId)
      .eq('standard_base', base)
      .is('deleted_at', null)
      .maybeSingle()
    const { error } = copy
      ? await admin
          .from('shop_roles')
          .update({ permissions, menu_hidden_links, catalog_version: CATALOG_VERSION, updated_by: userId })
          .eq('id', copy.id)
      : await admin.from('shop_roles').insert({
          tenant_id: tenantId,
          name: standardName(base),
          base_role: base,
          standard_base: base,
          permissions,
          menu_hidden_links,
          catalog_version: CATALOG_VERSION,
          created_by: userId,
          updated_by: userId,
        })
    if (error) return { ok: false, error: 'generic' }
    await logAudit({ tenantId, userId, action: 'shop_role_save', tableName: 'shop_roles', recordId: copy?.id ?? tenantId, changes: { standard: base, permissions, menu_hidden_links } })
    revalidatePath('/settings/roles')
    return { ok: true, choice: input.choice }
  }

  const name = String(input.name ?? '').trim()
  if (name.length < 1 || name.length > 40 || name.startsWith('__')) return { ok: false, error: 'name' }
  const description = String(input.description ?? '').trim().slice(0, 200) || null

  if (input.choice === 'new') {
    const base = input.base
    if (!isBaseRole(base)) return { ok: false, error: 'generic' }
    const permissions = cleanPermissionList(keys, base as BaseRole)
    const { data, error } = await admin
      .from('shop_roles')
      .insert({
        tenant_id: tenantId,
        name,
        description,
        base_role: base,
        permissions,
        menu_hidden_links,
        catalog_version: CATALOG_VERSION,
        created_by: userId,
        updated_by: userId,
      })
      .select('id')
      .single()
    if (error) return { ok: false, error: error.code === '23505' ? 'duplicateName' : 'generic' }
    await logAudit({ tenantId, userId, action: 'shop_role_save', tableName: 'shop_roles', recordId: data.id, changes: { created: true, name, base, permissions, menu_hidden_links } })
    revalidatePath('/settings/roles')
    revalidatePath('/team')
    return { ok: true, choice: `shop:${data.id}` }
  }

  const m = /^shop:([0-9a-f-]{36})$/i.exec(input.choice)
  if (!m) return { ok: false, error: 'generic' }
  const { data: row } = await admin
    .from('shop_roles')
    .select('id, base_role, standard_base, name, permissions, menu_hidden_links')
    .eq('tenant_id', tenantId)
    .eq('id', m[1])
    .is('deleted_at', null)
    .maybeSingle()
  if (!row || row.standard_base != null || !isBaseRole(row.base_role)) return { ok: false, error: 'notFound' }
  const permissions = cleanPermissionList(keys, row.base_role)
  const { error } = await admin
    .from('shop_roles')
    .update({ name, description, permissions, menu_hidden_links, catalog_version: CATALOG_VERSION, updated_by: userId })
    .eq('id', row.id)
  if (error) return { ok: false, error: error.code === '23505' ? 'duplicateName' : 'generic' }
  await logAudit({
    tenantId,
    userId,
    action: 'shop_role_save',
    tableName: 'shop_roles',
    recordId: row.id,
    changes: {
      name_before: row.name,
      name,
      permissions_before: row.permissions,
      permissions,
      menu_hidden_before: row.menu_hidden_links,
      menu_hidden_links,
    },
  })
  revalidatePath('/settings/roles')
  revalidatePath('/team')
  return { ok: true, choice: input.choice }
}

/** A standard role back to the program's defaults; or a shop role deleted. */
export async function deleteRoleAction(choice: string): Promise<RoleActionResult> {
  const { tenantId, userId } = await scope()
  const admin = createAdminClient()
  const baseText = choice.startsWith('base:') ? choice.slice(5) : null
  const base = isBaseRole(baseText) ? baseText : null
  const m = /^shop:([0-9a-f-]{36})$/i.exec(choice)
  if (!base && !m) return { ok: false, error: 'generic' }

  let q = admin.from('shop_roles').select('id, name, permissions').eq('tenant_id', tenantId).is('deleted_at', null)
  q = base ? q.eq('standard_base', base) : q.eq('id', m![1]).is('standard_base', null)
  const { data: row } = await q.maybeSingle()
  if (!row) return base ? { ok: true, choice } : { ok: false, error: 'notFound' }

  const { error } = await admin.from('shop_roles').update({ deleted_at: new Date().toISOString(), updated_by: userId }).eq('id', row.id)
  if (error) return { ok: false, error: /shop_role_in_use/.test(error.message) ? 'inUse' : 'generic' }
  await logAudit({
    tenantId,
    userId,
    action: 'shop_role_delete',
    tableName: 'shop_roles',
    recordId: row.id,
    changes: base ? { standard_reset: base, permissions_before: row.permissions } : { name: row.name, permissions_before: row.permissions },
  })
  revalidatePath('/settings/roles')
  revalidatePath('/team')
  return { ok: true, choice: base ? choice : 'base:manager' }
}
