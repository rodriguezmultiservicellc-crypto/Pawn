import 'server-only'

import { createAdminClient } from '@/lib/supabase/admin'
import { BASE_ROLES, isBaseRole, type BaseRole, type PermissionKey } from './catalog'
import { roleKeys } from './effective'
import { cleanHiddenLinks } from '@/lib/nav/menu-links'

/**
 * A shop's roles (patches/0191): the four standard roles (the shop's edited
 * copy, else the defaults) and the roles the shop made. shop_roles has RLS on
 * with NO policy — callers guard first (owner / chain_admin to change,
 * 'team.view' to read), then this reads with the service role.
 */

export type ShopRoleView = {
  /** 'base:manager' for a standard role, 'shop:<uuid>' for one the shop made. */
  choice: string
  /** The shop_roles row; null = a standard role never edited. */
  id: string | null
  /** Custom roles only; a standard role shows its base role's name. */
  name: string | null
  description: string | null
  base: BaseRole
  standard: boolean
  /** The shop changed this standard role (Back to the standard is offered). */
  edited: boolean
  permissions: PermissionKey[]
  /** Side-menu links this role hides (patches/0203); [] = the store's whole menu. */
  menuHidden: string[]
  memberCount: number
}

/** Stored name of a shop's copy of a standard role (never shown). */
const standardName = (base: BaseRole) => `__standard_${base}`

export async function loadShopRoles(tenantId: string): Promise<ShopRoleView[]> {
  const admin = createAdminClient()
  const [{ data: rows, error }, { data: members, error: mErr }] = await Promise.all([
    admin
      .from('shop_roles')
      .select('id, name, description, base_role, standard_base, permissions, catalog_version, menu_hidden_links, sort_order, created_at')
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
      .order('sort_order')
      .order('created_at'),
    admin.from('user_tenants').select('role, shop_role_id').eq('tenant_id', tenantId).eq('is_active', true),
  ])
  if (error || mErr) throw new Error(`shop_roles_read: ${(error ?? mErr)!.message}`)

  const count = (pred: (m: { role: string; shop_role_id: string | null }) => boolean) =>
    (members ?? []).filter(pred).length

  const standard: ShopRoleView[] = BASE_ROLES.map((base) => {
    const copy = (rows ?? []).find((r) => r.standard_base === base) ?? null
    return {
      choice: `base:${base}`,
      id: copy?.id ?? null,
      name: null,
      description: null,
      base,
      standard: true,
      edited: copy != null,
      permissions: [...roleKeys(base, copy)],
      menuHidden: cleanHiddenLinks(copy?.menu_hidden_links),
      memberCount: count((m) => m.role === base && m.shop_role_id == null),
    }
  })
  const custom: ShopRoleView[] = (rows ?? [])
    .filter((r) => r.standard_base == null && isBaseRole(r.base_role))
    .map((r) => {
      const base = r.base_role as BaseRole
      return {
        choice: `shop:${r.id}`,
        id: r.id,
        name: r.name,
        description: r.description,
        base,
        standard: false,
        edited: false,
        permissions: [...roleKeys(base, r)],
        menuHidden: cleanHiddenLinks(r.menu_hidden_links),
        memberCount: count((m) => m.shop_role_id === r.id),
      }
    })
  return [...standard, ...custom]
}

/**
 * What a "role" picked on the Team page means: 'owner' / 'chain_admin', a
 * standard role 'base:<role>' (or a bare base role), or a shop role
 * 'shop:<uuid>' of THIS shop.
 */
export async function resolveRoleChoice(
  tenantId: string,
  value: string,
): Promise<{ ok: true; role: 'owner' | 'chain_admin' | BaseRole; shopRoleId: string | null } | { ok: false; error: 'invalid' | 'not_found' }> {
  if (value === 'owner' || value === 'chain_admin') return { ok: true, role: value, shopRoleId: null }
  const bare = value.startsWith('base:') ? value.slice(5) : value
  if (isBaseRole(bare)) return { ok: true, role: bare, shopRoleId: null }
  const m = /^shop:([0-9a-f-]{36})$/i.exec(value)
  if (!m) return { ok: false, error: 'invalid' }
  const { data, error } = await createAdminClient()
    .from('shop_roles')
    .select('id, base_role, standard_base')
    .eq('tenant_id', tenantId)
    .eq('id', m[1])
    .is('deleted_at', null)
    .maybeSingle()
  if (error) throw new Error(`shop_roles_read: ${error.message}`)
  if (!data || data.standard_base != null || !isBaseRole(data.base_role)) return { ok: false, error: 'not_found' }
  return { ok: true, role: data.base_role, shopRoleId: data.id }
}

export { standardName }
