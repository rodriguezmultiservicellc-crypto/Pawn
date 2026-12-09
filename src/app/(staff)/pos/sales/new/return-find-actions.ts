'use server'

import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { customerSearchFilters } from '@/lib/customers/search'
import { mergeNewest } from '@/lib/search/merge'
import { isLightspeedOwned } from '@/lib/imports/lightspeed-owned'
import { returnPermission } from '@/lib/pos/returns'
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
 * its number, or the customer's name / phone (one filter per word, as Sale
 * history). Only sales that can still be returned (completed / partly
 * returned), never one Lightspeed still owns (rule 40). 'pos.sell' to look;
 * the return screen checks the return permission of each sale again.
 */
export async function findReturnableSalesAction(rawQ: string): Promise<ReturnableSale[]> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) return []
  const { supabase } = await requirePermission(ctx.tenantId, 'pos.sell')
  const tenantId = ctx.tenantId
  const q = String(rawQ ?? '').trim().replace(/[%_,()\\]/g, '').slice(0, 40)
  if (q.length < 2) return []

  const base = (select: string) =>
    supabase
      .from('sales')
      .select(select)
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
      .in('status', ['completed', 'partial_returned'])
  const nameFilters = customerSearchFilters(q, ['first_name', 'last_name', 'phone'])
  const byName = () => {
    let query = base(`${SALE_COLUMNS}, customers!inner(first_name, last_name)`)
    for (const f of nameFilters) query = query.or(f, { referencedTable: 'customers' })
    return query
  }
  const [numbered, named] = await Promise.all([
    base(`${SALE_COLUMNS}, customer:customers(first_name, last_name)`)
      .ilike('sale_number', `%${q}%`)
      .order('created_at', { ascending: false })
      .limit(20),
    nameFilters.length ? byName().order('created_at', { ascending: false }).limit(20) : Promise.resolve({ data: [] }),
  ])
  const rows = mergeNewest(
    ((numbered.data ?? []) as unknown as Row[]),
    ((named.data ?? []) as unknown as Row[]).map((r) => ({ ...r, customer: r.customers ?? null })),
  ).slice(0, 20)

  const out: ReturnableSale[] = []
  for (const r of rows) {
    if (await isLightspeedOwned(supabase, r)) continue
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
