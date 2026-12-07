'use server'

/**
 * The header search (Eddy, 2026-11-28): one box for the whole program. Type
 * "eddy" and see where it appears in POS, Pawns, Repairs, Customers and
 * Inventory.
 *
 * Each area reuses the search its own list page already does, so the box and
 * the list never disagree:
 *   customers  every word on first / last name, phone (digits), email, ID
 *              number — customerSearchFilters
 *   pawns      ticket number, OR the customer by name / phone (two queries,
 *              merged, as /pawn does)
 *   repairs    ticket number, envelope number or title, OR the customer by
 *              name / phone
 *   POS        sale number, a layaway's envelope number, OR the customer by
 *              name / phone
 *   inventory  inventorySearchFilters (SKU, description, brand, serial, metal,
 *              category, weight…)
 *
 * Tenant-scoped (rule 8) under the staff role check (rule 10), with the
 * caller's own client (RLS stays on). Pawns / repairs / POS only when the
 * shop has that module (rule 16). At most RESULT_LIMIT rows per area;
 * `more` says the list page has others.
 */

import { getCtx } from '@/lib/supabase/ctx'
import { requireRoleInTenant } from '@/lib/supabase/guards'
import { customerSearchFilters } from '@/lib/customers/search'
import { inventorySearchFilters } from '@/lib/inventory/search'
import { containsPattern, mergeNewest } from '@/lib/search/merge'
import type { LoanStatus, RepairStatus, SaleStatus, TenantRole } from '@/types/database-aliases'
import { layawayIdOf } from '@/lib/pos/sale-href'

const STAFF_ROLES: TenantRole[] = ['owner', 'chain_admin', 'manager', 'pawn_clerk', 'repair_tech', 'appraiser']
const RESULT_LIMIT = 8
/** Pulled per query before merging, so the merged list still has 8 newest. */
const FETCH = RESULT_LIMIT + 1

export type SearchCustomer = { id: string; name: string; phone: string | null; email: string | null }
export type SearchPawn = {
  id: string
  ticket_number: string
  customer: string | null
  principal: number
  status: LoanStatus
  created_at: string
}
export type SearchRepair = {
  id: string
  ticket_number: string
  /** Envelope number (patches/0188). */
  envelope: string | null
  customer: string | null
  title: string
  status: RepairStatus
  created_at: string
}
export type SearchSale = {
  id: string
  /** Set when the sale is a layaway: it opens the layaway page (saleHref). */
  layaway_id: string | null
  /** The layaway's envelope number (patches/0181). */
  envelope: string | null
  sale_number: string
  customer: string | null
  total: number
  status: SaleStatus
  created_at: string
}
export type SearchItem = {
  id: string
  sku: string
  description: string
  status: string
  list_price: number | null
}

export type Area<T> = { rows: T[]; more: boolean }

export type GlobalSearchResult = {
  query: string
  /** null = the shop does not have that module (no tab). */
  pos: Area<SearchSale> | null
  pawns: Area<SearchPawn> | null
  repairs: Area<SearchRepair> | null
  customers: Area<SearchCustomer>
  inventory: Area<SearchItem>
}

type Person = { first_name: string | null; last_name: string | null } | null

const personName = (c: Person): string | null =>
  c ? [c.last_name, c.first_name].filter(Boolean).join(', ') || null : null

/** The newest RESULT_LIMIT of two result lists, each row once. */
function merge<T extends { id: string; created_at: string }>(a: T[], b: T[]): Area<T> {
  return area(mergeNewest(a, b))
}

function area<T>(rows: T[]): Area<T> {
  return { rows: rows.slice(0, RESULT_LIMIT), more: rows.length > RESULT_LIMIT }
}

export async function globalSearchAction(raw: string): Promise<GlobalSearchResult | null> {
  const q = String(raw ?? '').trim().slice(0, 80)
  if (q.length < 2) return null
  const ctx = await getCtx()
  if (!ctx?.tenantId) return null
  const tenantId = ctx.tenantId
  const { supabase } = await requireRoleInTenant(tenantId, STAFF_ROLES)

  const { data: tenant } = await supabase
    .from('tenants')
    .select('has_pawn, has_repair, has_retail')
    .eq('id', tenantId)
    .maybeSingle()

  const nameFilters = customerSearchFilters(q, ['first_name', 'last_name', 'phone'])
  const like = containsPattern(q)

  // Customers ──────────────────────────────────────────────────────────────
  const customers = (async (): Promise<Area<SearchCustomer>> => {
    const filters = customerSearchFilters(q, ['first_name', 'last_name', 'phone', 'email', 'id_number'])
    if (filters.length === 0) return { rows: [], more: false }
    let sel = supabase
      .from('customers')
      .select('id, first_name, last_name, phone, email')
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
    for (const f of filters) sel = sel.or(f)
    const { data } = await sel.order('last_name').order('first_name').limit(FETCH)
    return area(
      (data ?? []).map((c) => ({
        id: c.id,
        name: personName(c) ?? '',
        phone: c.phone,
        email: c.email,
      })),
    )
  })()

  // Pawns ──────────────────────────────────────────────────────────────────
  const pawns = (async (): Promise<Area<SearchPawn> | null> => {
    if (!tenant?.has_pawn) return null
    const cols = 'id, ticket_number, principal, status, created_at'
    const base = () =>
      supabase.from('loans').select(`${cols}, customer:customers(first_name, last_name)`).eq('tenant_id', tenantId).is('deleted_at', null)
    let byName = supabase
      .from('loans')
      .select(`${cols}, customers!inner(first_name, last_name)`)
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
    for (const f of nameFilters) byName = byName.or(f, { referencedTable: 'customers' })
    const [a, b] = await Promise.all([
      base().ilike('ticket_number', like).order('created_at', { ascending: false }).limit(FETCH),
      nameFilters.length ? byName.order('created_at', { ascending: false }).limit(FETCH) : Promise.resolve({ data: [] }),
    ])
    const row = (l: { id: string; ticket_number: string | null; principal: number | string; status: string; created_at: string }, c: Person) => ({
      id: l.id,
      ticket_number: l.ticket_number ?? '',
      customer: personName(c),
      principal: Number(l.principal),
      status: l.status as LoanStatus,
      created_at: l.created_at,
    })
    return merge(
      (a.data ?? []).map((l) => row(l, l.customer)),
      ((b.data ?? []) as Array<Parameters<typeof row>[0] & { customers: Person }>).map((l) => row(l, l.customers)),
    )
  })()

  // Repairs ────────────────────────────────────────────────────────────────
  const repairs = (async (): Promise<Area<SearchRepair> | null> => {
    if (!tenant?.has_repair) return null
    const cols = 'id, ticket_number, title, status, created_at, tracking_number'
    let byName = supabase
      .from('repair_tickets')
      .select(`${cols}, customers!inner(first_name, last_name)`)
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
    for (const f of nameFilters) byName = byName.or(f, { referencedTable: 'customers' })
    const [a, b] = await Promise.all([
      supabase
        .from('repair_tickets')
        .select(`${cols}, customer:customers(first_name, last_name)`)
        .eq('tenant_id', tenantId)
        .is('deleted_at', null)
        .or(`ticket_number.ilike.${like},tracking_number.ilike.${like},title.ilike.${like}`)
        .order('created_at', { ascending: false })
        .limit(FETCH),
      nameFilters.length ? byName.order('created_at', { ascending: false }).limit(FETCH) : Promise.resolve({ data: [] }),
    ])
    const row = (r: { id: string; ticket_number: string | null; title: string; status: string; created_at: string; tracking_number: string | null }, c: Person) => ({
      id: r.id,
      ticket_number: r.ticket_number ?? '',
      envelope: r.tracking_number,
      customer: personName(c),
      title: r.title,
      status: r.status as RepairStatus,
      created_at: r.created_at,
    })
    return merge(
      (a.data ?? []).map((r) => row(r, r.customer)),
      ((b.data ?? []) as Array<Parameters<typeof row>[0] & { customers: Person }>).map((r) => row(r, r.customers)),
    )
  })()

  // POS (sales) ────────────────────────────────────────────────────────────
  const pos = (async (): Promise<Area<SearchSale> | null> => {
    if (!tenant?.has_retail) return null
    const cols = 'id, sale_number, total, status, created_at, layaways(id, tracking_number)'
    let byName = supabase
      .from('sales')
      .select(`${cols}, customers!inner(first_name, last_name)`)
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
    for (const f of nameFilters) byName = byName.or(f, { referencedTable: 'customers' })
    const [a, b, e] = await Promise.all([
      supabase
        .from('sales')
        .select(`${cols}, customer:customers(first_name, last_name)`)
        .eq('tenant_id', tenantId)
        .is('deleted_at', null)
        .ilike('sale_number', like)
        .order('created_at', { ascending: false })
        .limit(FETCH),
      nameFilters.length ? byName.order('created_at', { ascending: false }).limit(FETCH) : Promise.resolve({ data: [] }),
      // A layaway's envelope number (patches/0181).
      supabase
        .from('sales')
        .select('id, sale_number, total, status, created_at, layaways!inner(id, tracking_number), customer:customers(first_name, last_name)')
        .eq('tenant_id', tenantId)
        .is('deleted_at', null)
        .ilike('layaways.tracking_number', like)
        .order('created_at', { ascending: false })
        .limit(FETCH),
    ])
    type Lay = { id: string; tracking_number: string | null }
    const row = (s: { id: string; sale_number: string | null; total: number | string; status: string; created_at: string; layaways: Lay | Lay[] | null }, c: Person) => {
      const lay = Array.isArray(s.layaways) ? (s.layaways[0] ?? null) : s.layaways
      return {
        id: s.id,
        layaway_id: layawayIdOf(s.layaways),
        envelope: lay?.tracking_number ?? null,
        sale_number: s.sale_number ?? '',
        customer: personName(c),
        total: Number(s.total),
        status: s.status as SaleStatus,
        created_at: s.created_at,
      }
    }
    return area(
      mergeNewest(
        mergeNewest(
          (e.data ?? []).map((s) => row(s, s.customer)),
          (a.data ?? []).map((s) => row(s, s.customer)),
        ),
        ((b.data ?? []) as Array<Parameters<typeof row>[0] & { customers: Person }>).map((s) => row(s, s.customers)),
      ),
    )
  })()

  // Inventory ──────────────────────────────────────────────────────────────
  const inventory = (async (): Promise<Area<SearchItem>> => {
    const filters = inventorySearchFilters(q)
    if (filters.length === 0) return { rows: [], more: false }
    let sel = supabase
      .from('inventory_items')
      .select('id, sku, description, status, list_price')
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
    for (const f of filters) sel = sel.or(f)
    const { data } = await sel.order('created_at', { ascending: false }).limit(FETCH)
    return area(
      (data ?? []).map((i) => ({
        id: i.id,
        sku: i.sku ?? '',
        description: i.description ?? '',
        status: i.status,
        list_price: i.list_price == null ? null : Number(i.list_price),
      })),
    )
  })()

  const [c, p, r, s, i] = await Promise.all([customers, pawns, repairs, pos, inventory])
  return { query: q, pos: s, pawns: p, repairs: r, customers: c, inventory: i }
}
