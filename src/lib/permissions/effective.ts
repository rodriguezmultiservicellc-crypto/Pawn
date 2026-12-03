/**
 * What one person can do at one shop (patches/0191). Pure.
 *
 *   owner / chain_admin   everything
 *   client / no role      nothing
 *   staff                 their role's keys + their own extras, each kept
 *                         only if their base role may hold it (`grantable`)
 *
 * Their role = the shop role they are on (user_tenants.shop_role_id), else
 * the shop's edited copy of the standard role for their base role, else the
 * standard role's defaults. A role saved under an older catalog gets every
 * key added since at its default (so a new feature reaches people without
 * every owner re-saving their roles).
 */

import {
  CATALOG_VERSION,
  PERMISSIONS,
  PERMISSION_KEYS,
  defaultPermissions,
  grantable,
  isBaseRole,
  isPermissionKey,
  type BaseRole,
  type PermissionKey,
} from './catalog'

export type StoredRole = {
  base_role: string
  permissions: ReadonlyArray<string>
  catalog_version: number
}

/** A role's keys: what it stored, plus keys newer than it at their default. */
export function roleKeys(base: BaseRole, stored: StoredRole | null): Set<PermissionKey> {
  if (!stored) return new Set(defaultPermissions(base))
  const out = new Set<PermissionKey>()
  for (const k of stored.permissions) if (isPermissionKey(k)) out.add(k)
  if (stored.catalog_version < CATALOG_VERSION) {
    for (const k of PERMISSION_KEYS) {
      const d = PERMISSIONS[k]
      if (d.since > stored.catalog_version && (d.defaults as ReadonlyArray<BaseRole>).includes(base)) out.add(k)
    }
  }
  return out
}

export function effectivePermissions(args: {
  role: string | null
  /** The shop role they are on, or the shop's copy of their standard role; null = defaults. */
  stored: StoredRole | null
  extras: ReadonlyArray<string>
}): Set<PermissionKey> {
  const { role } = args
  if (role === 'owner' || role === 'chain_admin') return new Set(PERMISSION_KEYS)
  if (!isBaseRole(role)) return new Set()
  // A stored role on another base never applies (the DB refuses it; belt and braces).
  const stored = args.stored && args.stored.base_role === role ? args.stored : null
  const out = roleKeys(role, stored)
  for (const k of args.extras) if (isPermissionKey(k)) out.add(k)
  for (const k of out) if (!grantable(k, role)) out.delete(k)
  return out
}

/** Clean a list typed in the editor: known keys the base role may hold, catalog order. */
export function cleanPermissionList(keys: ReadonlyArray<string>, base: BaseRole): PermissionKey[] {
  const want = new Set(keys)
  return PERMISSION_KEYS.filter((k) => want.has(k) && grantable(k, base))
}
