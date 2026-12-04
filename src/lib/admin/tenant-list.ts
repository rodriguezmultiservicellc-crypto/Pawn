/**
 * Admin → Tenants list (modeled on Luna Azul's Agencies list, Eddy
 * 2026-12-04): tabs by STORE TYPE (patches/0180) with counts, a search, an
 * Active / Disabled filter, and every chain's branches folded under their HQ.
 *
 * Pure — tested in tenant-list.test.ts.
 */

import type { TenantType } from '@/types/database-aliases'

export type AdminTenantRow = {
  id: string
  name: string
  dba: string | null
  email: string | null
  city: string | null
  state: string | null
  tenant_type: TenantType
  parent_tenant_id: string | null
  is_active: boolean
  created_at: string
  has_pawn: boolean
  has_repair: boolean
  has_retail: boolean
  has_firearms: boolean
  store_type_id: string | null
  /** The plan on its subscription, or null (no subscription row yet). */
  plan: string | null
  subscriptionStatus: string | null
}

/** 'all', 'none' (no store type) or a store type's id. */
export type TenantTab = string
export type ActiveFilter = 'all' | 'active' | 'disabled'

export function displayName(r: { name: string; dba: string | null }): string {
  return r.dba?.trim() || r.name
}

export function inTab(r: AdminTenantRow, tab: TenantTab): boolean {
  if (tab === 'all') return true
  if (tab === 'none') return r.store_type_id === null
  return r.store_type_id === tab
}

/** How many stores each tab holds (all / none / every type id present). */
export function tabCounts(rows: ReadonlyArray<AdminTenantRow>): Map<TenantTab, number> {
  const m = new Map<TenantTab, number>([['all', rows.length], ['none', 0]])
  for (const r of rows) {
    const k = r.store_type_id ?? 'none'
    m.set(k, (m.get(k) ?? 0) + 1)
  }
  return m
}

/** Search (name, DBA, email, city — case and accents ignored) + Active / Disabled. */
export function filterTenants(
  rows: ReadonlyArray<AdminTenantRow>,
  f: { tab: TenantTab; search: string; active: ActiveFilter },
): AdminTenantRow[] {
  const q = fold(f.search.trim())
  return rows.filter(
    (r) =>
      inTab(r, f.tab) &&
      (f.active === 'all' || (f.active === 'active') === r.is_active) &&
      (!q || [r.name, r.dba, r.email, r.city].some((v) => v && fold(v).includes(q))),
  )
}

export type TenantListEntry =
  /** A store with no branches shown under it. */
  | { kind: 'row'; row: AdminTenantRow }
  /** A chain HQ that is shown, with its shown branches. */
  | { kind: 'chain'; row: AdminTenantRow; branches: AdminTenantRow[] }
  /** Branches whose HQ is filtered out: a folder header named after the HQ. */
  | { kind: 'folder'; hqId: string; hqName: string; branches: AdminTenantRow[] }

/**
 * Fold branches under their HQ. `all` is EVERY tenant (so a folder can be
 * named after an HQ the filter hid); `shown` is what the filters left, in
 * the order to show. A branch whose HQ is unknown stays a plain row.
 */
export function groupChains(
  all: ReadonlyArray<AdminTenantRow>,
  shown: ReadonlyArray<AdminTenantRow>,
): TenantListEntry[] {
  const byId = new Map(all.map((r) => [r.id, r]))
  const branchesOf = new Map<string, AdminTenantRow[]>()
  const top: AdminTenantRow[] = []
  for (const r of shown) {
    const hq = r.parent_tenant_id ? byId.get(r.parent_tenant_id) : undefined
    if (hq) {
      const list = branchesOf.get(hq.id) ?? []
      list.push(r)
      branchesOf.set(hq.id, list)
    } else {
      top.push(r)
    }
  }
  const topIds = new Set(top.map((r) => r.id))
  const out: TenantListEntry[] = []
  for (const r of top) {
    const branches = branchesOf.get(r.id)
    out.push(branches?.length ? { kind: 'chain', row: r, branches } : r.tenant_type === 'chain_hq' ? { kind: 'chain', row: r, branches: [] } : { kind: 'row', row: r })
  }
  for (const [hqId, branches] of branchesOf) {
    if (topIds.has(hqId)) continue
    out.push({ kind: 'folder', hqId, hqName: displayName(byId.get(hqId)!), branches })
  }
  return out
}

function fold(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}
