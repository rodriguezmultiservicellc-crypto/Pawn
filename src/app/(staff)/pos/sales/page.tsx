import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { loadTenantRules } from '@/lib/jurisdictions/load'
import { dayStartInTimezone } from '@/lib/jurisdictions/rules'
import { addDaysIso } from '@/lib/pawn/math'
import { toMoney } from '@/lib/pos/cart'
import { customerSearchFilters } from '@/lib/customers/search'
import { mergeNewest } from '@/lib/search/merge'
import type { SaleKind, SaleStatus } from '@/types/database-aliases'
import SaleHistoryContent, { type SaleHistoryRow } from './content'
import { layawayIdOf } from '@/lib/pos/sale-href'
import { CARD_TOOK_MONEY } from '@/lib/pos/drawer-cash'
import { withoutVoidedLayawaySalePayments } from '@/lib/pos/layaway-sale-payments-server'

/**
 * Sale history — every sale for the shop, newest first, with filters.
 * The /pos hub only shows the last 25; this is the full book. Linked from
 * the sidebar (POS → Sale history) and from a customer's Sales panel
 * (?customer=<id>).
 */

const PAGE_SIZE = 50
const STATUSES: ReadonlyArray<SaleStatus> = ['open', 'completed', 'voided']
const KINDS: ReadonlyArray<SaleKind> = ['retail', 'layaway', 'metal']
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const UUID = /^[0-9a-f-]{36}$/i

type SearchParams = Promise<{
  status?: string
  kind?: string
  customer?: string
  from?: string
  to?: string
  q?: string
  page?: string
}>

export default async function SaleHistoryPage(props: { searchParams: SearchParams }) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')

  const { data: tenant } = await ctx.supabase
    .from('tenants')
    .select('has_retail')
    .eq('id', ctx.tenantId)
    .maybeSingle()
  if (!tenant?.has_retail) redirect('/dashboard')

  const params = await props.searchParams
  const status = STATUSES.includes(params.status as SaleStatus) ? (params.status as SaleStatus) : null
  const kind = KINDS.includes(params.kind as SaleKind) ? (params.kind as SaleKind) : null
  const customer = params.customer && UUID.test(params.customer) ? params.customer : null
  const from = params.from && ISO_DATE.test(params.from) ? params.from : null
  const to = params.to && ISO_DATE.test(params.to) ? params.to : null
  const q = (params.q ?? '').trim().replace(/[%_,()\\]/g, '').slice(0, 40)
  const page = Math.max(1, Math.floor(Number(params.page) || 1))

  // Date range is the shop's calendar day, not UTC's (CLAUDE.md rule 18).
  const { timezone } = await loadTenantRules(ctx.supabase, ctx.tenantId)

  const tenantId: string = ctx.tenantId
  const SALE_COLUMNS = 'id, sale_number, sale_kind, status, total, paid_total, completed_at, created_at, customer_id, counterparty_name, layaways(id)'
  type ListedCustomer = { id: string; first_name: string; last_name: string }
  type ListedSale = {
    id: string
    sale_number: string | null
    sale_kind: string
    status: string
    total: number | string
    paid_total: number | string
    completed_at: string | null
    created_at: string
    customer_id: string | null
    /** The name an imported (Lightspeed) sale carries instead of a customer. */
    counterparty_name: string | null
    customer: ListedCustomer | null
    layaways: { id: string } | Array<{ id: string }> | null
  }

  /** The sales list with every filter but the search box applied. */
  const filtered = (select: string, head = false) => {
    let query = ctx.supabase
      .from('sales')
      .select(select, { count: 'exact', head })
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
    if (status) query = query.eq('status', status)
    if (kind) query = query.eq('sale_kind', kind)
    if (customer) query = query.eq('customer_id', customer)
    if (from) query = query.gte('created_at', dayStartInTimezone(from, timezone))
    if (to) query = query.lt('created_at', dayStartInTimezone(addDaysIso(to, 1), timezone))
    return query
  }

  let sales: ListedSale[]
  let total: number
  if (!q) {
    const { data, count } = await filtered(`${SALE_COLUMNS}, customer:customers(id, first_name, last_name)`)
      .order('created_at', { ascending: false })
      .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1)
    sales = (data ?? []) as unknown as ListedSale[]
    total = count ?? sales.length
  } else {
    // Search: the sale number OR the customer (name / phone, one filter per
    // word, as /pawn and the header search). The customer is in another
    // table, so these are two queries, merged. Each returns the first
    // `page` pages, so the merged list is right for the page asked.
    // Total = by number + by customer − both (a sale matching both is
    // counted once).
    const nameFilters = customerSearchFilters(q, ['first_name', 'last_name', 'phone'])
    const withName = (select: string, head = false) => {
      let query = filtered(`${select}, customers!inner(id, first_name, last_name)`, head)
      for (const f of nameFilters) query = query.or(f, { referencedTable: 'customers' })
      return query
    }
    const upTo = Math.min(page * PAGE_SIZE, 1000) - 1
    const number = `%${q}%`
    const empty = { data: [], count: 0 }
    const [byNumber, byName, both] = await Promise.all([
      filtered(`${SALE_COLUMNS}, customer:customers(id, first_name, last_name)`)
        .ilike('sale_number', number)
        .order('created_at', { ascending: false })
        .range(0, upTo),
      nameFilters.length
        ? withName(SALE_COLUMNS).order('created_at', { ascending: false }).range(0, upTo)
        : Promise.resolve(empty),
      nameFilters.length ? withName('id', true).ilike('sale_number', number) : Promise.resolve(empty),
    ])
    sales = mergeNewest(
      (byNumber.data ?? []) as unknown as ListedSale[],
      ((byName.data ?? []) as unknown as Array<ListedSale & { customers: ListedCustomer | null }>).map((s) => ({
        ...s,
        customer: s.customers,
      })),
    ).slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
    total = (byNumber.count ?? 0) + (byName.count ?? 0) - (both.count ?? 0)
  }

  let customerName: string | null = null
  if (customer) {
    const { data: c } = await ctx.supabase
      .from('customers')
      .select('first_name, last_name')
      .eq('id', customer)
      .eq('tenant_id', ctx.tenantId)
      .maybeSingle()
    customerName = c ? `${c.last_name}, ${c.first_name}` : null
  }

  // How each listed sale was paid: every tender that took money, by type
  // (a declined card try is its own row and is left out).
  const tendersBySale = new Map<string, Map<string, number>>()
  if (sales.length > 0) {
    const { data: allPays } = await ctx.supabase
      .from('sale_payments')
      .select('sale_id, amount, payment_method, card_present_status, occurred_at')
      .eq('tenant_id', tenantId)
      .in('sale_id', sales.map((s) => s.id))
      .is('deleted_at', null)
    // A voided layaway payment keeps its sale_payments twin (patches/0164).
    const pays = await withoutVoidedLayawaySalePayments(
      ctx.supabase,
      tenantId,
      (allPays ?? []).map((p) => ({ ...p, amount: toMoney(p.amount), method: p.payment_method as string })),
    )
    for (const p of pays) {
      if (p.payment_method === 'card' && !CARD_TOOK_MONEY.has(p.card_present_status)) continue
      const m = tendersBySale.get(p.sale_id) ?? new Map<string, number>()
      m.set(p.payment_method, (m.get(p.payment_method) ?? 0) + toMoney(p.amount))
      tendersBySale.set(p.sale_id, m)
    }
  }

  const rows: SaleHistoryRow[] = sales.map((s) => {
    const c = s.customer
    return {
      id: s.id,
      layaway_id: layawayIdOf(s.layaways),
      sale_number: s.sale_number ?? '',
      sale_kind: s.sale_kind as SaleKind,
      status: s.status as SaleStatus,
      total: toMoney(s.total),
      paid_total: toMoney(s.paid_total),
      at: s.completed_at ?? s.created_at,
      customer_id: s.customer_id,
      customer_name: c ? `${c.last_name}, ${c.first_name}` : (s.counterparty_name ?? null),
      tenders: [...(tendersBySale.get(s.id) ?? new Map<string, number>())]
        .map(([method, amount]) => ({ method, amount }))
        .sort((a, b) => b.amount - a.amount),
    }
  })

  return (
    <SaleHistoryContent
      rows={rows}
      total={total}
      page={page}
      pageSize={PAGE_SIZE}
      filters={{ status, kind, customer, from, to, q }}
      customerName={customerName}
    />
  )
}
