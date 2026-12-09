'use server'

import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { customerSearchFilters } from '@/lib/customers/search'
import { mergeNewest } from '@/lib/search/merge'
import { returnPermission } from '@/lib/pos/returns'
import { itemSearchTerms } from '@/lib/pos/item-search-words'
import { dayStartInTimezone } from '@/lib/jurisdictions/rules'
import { addDaysIso } from '@/lib/pawn/math'

const DAY = /^\d{4}-\d{2}-\d{2}$/
import { toMoney } from '@/lib/pos/cart'

export type ReturnableSale = {
  id: string
  saleNumber: string
  kind: string
  status: string
  total: number
  returned: number
  at: string
  customer: string | null
  /** The person may issue a return on it ('pos.sell', a layaway's 'pos.layaway_cancel'). */
  allowed: boolean
}

const SALE_COLUMNS = 'id, tenant_id, sale_number, sale_kind, status, total, returned_total, completed_at, created_at, legacy_ref, counterparty_name'

type Row = {
  id: string
  tenant_id: string
  sale_number: string | null
  sale_kind: string
  status: string
  total: number | string
  returned_total: number | string
  completed_at: string | null
  created_at: string
  legacy_ref: string | null
  counterparty_name: string | null
  customer?: { first_name: string; last_name: string } | null
  customers?: { first_name: string; last_name: string } | null
}

/**
 * New sale → Return (Eddy, 2026-12-09): find the sale to return against by
 * its number, the customer's name / phone (one filter per word, as Sale
 * history), or what was sold (karat, weight, metal / color, stones, SKU —
 * sale_search_by_items, patches/0213), or — nothing typed — the most
 * recent. Only sales that can still be returned (completed / partly
 * returned), never one Lightspeed still owns (rule 40). 'pos.sell' to look;
 * the return screen checks the return permission of each sale again.
 */
export async function findReturnableSalesAction(
  rawQ: string,
  dates: { from?: string; to?: string } = {},
): Promise<ReturnableSale[]> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) return []
  const { supabase } = await requirePermission(ctx.tenantId, 'pos.sell')
  const tenantId = ctx.tenantId
  const q = String(rawQ ?? '').trim().replace(/[%_,()\\]/g, '').slice(0, 40)

  // Date range (Eddy, 2026-12-09): the shop's days, on when the sale was
  // completed (every returnable sale has completed_at). Either end may be empty.
  const { data: shop } = await createAdminClient().from('tenants').select('timezone').eq('id', tenantId).maybeSingle()
  const timezone = shop?.timezone ?? 'America/New_York'
  const fromIso = dates.from && DAY.test(dates.from) ? dayStartInTimezone(dates.from, timezone) : null
  const toIso = dates.to && DAY.test(dates.to) ? dayStartInTimezone(addDaysIso(dates.to, 1), timezone) : null

  const base = (select: string) => {
    let query = supabase
      .from('sales')
      .select(select)
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
      .in('status', ['completed', 'partial_returned'])
    if (fromIso) query = query.gte('completed_at', fromIso)
    if (toIso) query = query.lt('completed_at', toIso)
    return query
  }
  // Lightspeed's own sales are dropped after the read: fetch more than shown
  // so they cannot crowd out the shop's own (a walk-in cash sale has no
  // customer and is found only by its number or in the recent list).
  const FETCH = 60
  const withCustomer = `${SALE_COLUMNS}, customer:customers(first_name, last_name)`
  let rows: Row[]
  if (!q) {
    // Nothing typed yet: the most recent sales that can still be returned.
    const { data } = await base(withCustomer).order('created_at', { ascending: false }).limit(FETCH)
    rows = (data ?? []) as unknown as Row[]
  } else {
    const nameFilters = customerSearchFilters(q, ['first_name', 'last_name', 'phone'])
    const byName = () => {
      let query = base(`${SALE_COLUMNS}, customers!inner(first_name, last_name)`)
      for (const f of nameFilters) query = query.or(f, { referencedTable: 'customers' })
      return query
    }
    // What was sold: karat, weight ("8g"), metal / color, stones, SKU…
    // (patches/0213). Service role after the permission check, tenant passed.
    const byItems = async (): Promise<Row[]> => {
      const { data: hits, error } = await createAdminClient().rpc('sale_search_by_items', {
        p_tenant_id: tenantId,
        // From the raw text: the number filter's clean-up drops commas ("8,5g").
        // Passed as a parameter, never into a filter string (rule 53).
        p_terms: itemSearchTerms(String(rawQ ?? '').slice(0, 80)),
        p_limit: FETCH,
        p_from: fromIso ?? undefined,
        p_to: toIso ?? undefined,
      })
      if (error) throw new Error(error.message)
      const ids = (hits ?? []).map((h) => h.sale_id)
      if (!ids.length) return []
      const { data } = await base(withCustomer).in('id', ids)
      return (data ?? []) as unknown as Row[]
    }
    const [numbered, named, items] = await Promise.all([
      base(withCustomer).ilike('sale_number', `%${q}%`).order('created_at', { ascending: false }).limit(FETCH),
      nameFilters.length ? byName().order('created_at', { ascending: false }).limit(FETCH) : Promise.resolve({ data: [] }),
      byItems(),
    ])
    rows = mergeNewest(
      mergeNewest(
        ((numbered.data ?? []) as unknown as Row[]),
        ((named.data ?? []) as unknown as Row[]).map((r) => ({ ...r, customer: r.customers ?? null })),
      ),
      items,
    )
  }

  // An imported sale is the shop's only when it is a layaway that moved here
  // (rule 40) — one read for all of them, same test as isLightspeedOwned.
  const imported = rows.filter((r) => r.legacy_ref).map((r) => r.id)
  const moved = new Set<string>()
  if (imported.length) {
    const { data } = await supabase
      .from('layaways')
      .select('sale_id')
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
      .in('sale_id', imported)
    for (const l of data ?? []) if (l.sale_id) moved.add(l.sale_id)
  }

  const out: ReturnableSale[] = []
  for (const r of rows) {
    if (r.legacy_ref && !moved.has(r.id)) continue
    if (out.length >= 20) break
    out.push({
      id: r.id,
      saleNumber: r.sale_number ?? '',
      kind: r.sale_kind,
      status: r.status,
      total: toMoney(r.total),
      returned: toMoney(r.returned_total),
      at: r.completed_at ?? r.created_at,
      customer: r.customer ? `${r.customer.first_name} ${r.customer.last_name}`.trim() : r.counterparty_name,
      allowed: ctx.can(returnPermission(r.sale_kind)),
    })
  }
  return out
}
