/**
 * Which stores a person sees on /all-stores (the multi-store dashboard,
 * modeled on Luna Azul's /portfolio). Pure, so it is tested.
 *
 * Two ways to hold several stores, both counted:
 *   - their own membership as owner or manager at each store, or
 *   - chain_admin at a chain HQ = every active branch under it.
 * The HQ row itself is not a store (no shop floor). Clerks, technicians and
 * appraisers never get the rollup — they keep the store switcher only.
 * A store reached two ways keeps the stronger access (owner-level first).
 */

export type PortfolioAccess = 'owner' | 'manager'

export type MembershipLite = { tenant_id: string; role: string }
export type TenantLite = {
  id: string
  name: string
  dba: string | null
  tenant_type: 'chain_hq' | 'shop' | 'standalone'
  parent_tenant_id: string | null
  is_active: boolean
  timezone: string
}

export type PortfolioStore = {
  id: string
  name: string
  timezone: string
  access: PortfolioAccess
  /** The HQ it belongs to, when it is a chain branch. */
  chainId: string | null
}

export const PORTFOLIO_MIN_STORES = 2

export function portfolioStores(memberships: MembershipLite[], tenants: TenantLite[]): PortfolioStore[] {
  const byId = new Map(tenants.map((t) => [t.id, t]))
  const out = new Map<string, PortfolioStore>()
  const add = (t: TenantLite, access: PortfolioAccess) => {
    if (!t.is_active || t.tenant_type === 'chain_hq') return
    const prev = out.get(t.id)
    if (prev && (prev.access === 'owner' || access === 'manager')) return
    out.set(t.id, {
      id: t.id,
      name: t.dba?.trim() || t.name,
      timezone: t.timezone,
      access,
      chainId: t.parent_tenant_id,
    })
  }

  for (const m of memberships) {
    const t = byId.get(m.tenant_id)
    if (!t) continue
    if (m.role === 'chain_admin' && t.tenant_type === 'chain_hq') {
      for (const child of tenants) if (child.parent_tenant_id === t.id) add(child, 'owner')
    } else if (m.role === 'owner' || m.role === 'chain_admin') {
      add(t, 'owner')
    } else if (m.role === 'manager') {
      add(t, 'manager')
    }
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name))
}

/** The calendar windows a store's numbers use, in ITS timezone. */
export function periodDates(today: string): { today: string; monthStart: string; yearStart: string } {
  return { today, monthStart: `${today.slice(0, 7)}-01`, yearStart: `${today.slice(0, 4)}-01-01` }
}
