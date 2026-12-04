import { redirect } from 'next/navigation'
import { lightspeedReceiptOf } from '@/lib/imports/lightspeed-sales'
import { getCtx } from '@/lib/supabase/ctx'
import LayawayListContent, {
  type LayawayListRow,
} from './content'
import { addDaysIso, todayDateString } from '@/lib/pawn/math'
import { toMoney } from '@/lib/pos/cart'
import { customerSearchFilters } from '@/lib/customers/search'
import { containsPattern } from '@/lib/search/merge'
import { counterReaderView } from '@/lib/pos/reader-server'
import { loadPaymentTypes } from '@/lib/pos/payment-types-server'
import type { LayawayStatus } from '@/types/database-aliases'

type SearchParams = Promise<{
  status?: string
  customer?: string
  due?: string
  q?: string
}>

export default async function LayawayListPage(props: {
  searchParams: SearchParams
}) {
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
  const statusFilter = (params.status ?? 'active') as LayawayStatus | 'all' | 'dueSoon'
  const customerFilter = (params.customer ?? '').trim()
  const dueWindow = (params.due ?? 'all') as 'all' | 'dueSoon7'
  const search = (params.q ?? '').trim().slice(0, 80)

  const today = todayDateString()
  const in7 = addDaysIso(today, 7)

  const tenantId = ctx.tenantId
  /** The list query with the tab / customer / due filters. `join` = how the customer is embedded. */
  const listQuery = (join: 'customers' | 'customers!inner') => {
    let q = ctx.supabase
      .from('layaways')
      .select(
        `id, layaway_number, customer_id, status, total_due, paid_total,
         balance_remaining, schedule_kind, first_payment_due, final_due_date,
         created_at, tracking_number,
         sale:sales(legacy_ref),
         customer:${join}(id, first_name, last_name, phone)` as 'id, layaway_number, customer_id, status, total_due, paid_total, balance_remaining, schedule_kind, first_payment_due, final_due_date, created_at, tracking_number, sale:sales(legacy_ref), customer:customers(id, first_name, last_name, phone)',
      )
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .limit(200)
    if (
      statusFilter === 'active' ||
      statusFilter === 'completed' ||
      statusFilter === 'cancelled' ||
      statusFilter === 'defaulted'
    ) {
      q = q.eq('status', statusFilter)
    }
    if (customerFilter) q = q.eq('customer_id', customerFilter)
    if (dueWindow === 'dueSoon7') {
      q = q
        .eq('status', 'active')
        .gte('first_payment_due', today)
        .lte('first_payment_due', in7)
    }
    return q
  }

  // Search: the customer's name / phone (every word must match, as in the
  // header search), the layaway number — Eddy, 2026-12-01 — or the envelope /
  // tracking number (patches/0181).
  let rows: Awaited<ReturnType<typeof listQuery>>['data']
  if (search) {
    const nameFilters = customerSearchFilters(search, ['first_name', 'last_name', 'phone'])
    let byName = listQuery('customers!inner')
    for (const f of nameFilters) byName = byName.or(f, { referencedTable: 'customer' })
    const [a, b, c] = await Promise.all([
      listQuery('customers').ilike('layaway_number', containsPattern(search)),
      nameFilters.length > 0 ? byName : Promise.resolve({ data: [] }),
      listQuery('customers').ilike('tracking_number', containsPattern(search)),
    ])
    const seen = new Set<string>()
    rows = [...(a.data ?? []), ...((b.data ?? []) as NonNullable<typeof a.data>), ...(c.data ?? [])]
      .filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)))
      .sort((x, y) => y.created_at.localeCompare(x.created_at))
  } else {
    rows = (await listQuery('customers')).data
  }

  const list: LayawayListRow[] = (rows ?? []).map((l) => {
    const c = (l as unknown as {
      customer: {
        id: string
        first_name: string
        last_name: string
        phone: string | null
      } | null
    }).customer
    return {
      id: l.id,
      layaway_number: l.layaway_number ?? '',
      tracking_number: l.tracking_number,
      customer_id: l.customer_id,
      customer_name: c ? `${c.last_name}, ${c.first_name}` : '—',
      status: l.status as LayawayStatus,
      total_due: toMoney(l.total_due),
      paid_total: toMoney(l.paid_total),
      balance_remaining: toMoney(l.balance_remaining),
      first_payment_due: l.first_payment_due,
      final_due_date: l.final_due_date,
      created_at: l.created_at,
      href: `/pos/layaways/${l.id}`,
      customer_href: `/customers/${l.customer_id}`,
      imported: false,
      lightspeed_receipt: lightspeedReceiptOf(l.sale?.legacy_ref)?.receipt ?? null,
    }
  })

  // Layaways finished in Lightspeed (rule 40): imported as completed layaway
  // SALES, with no layaway plan here. Shown on Completed / All, opening the
  // sale. A Lightspeed layaway that MOVED here (patches/0148) has a plan and
  // is already in the list above.
  if ((statusFilter === 'completed' || statusFilter === 'all') && !customerFilter && !search && dueWindow === 'all') {
    const { data: imported } = await ctx.supabase
      .from('sales')
      .select('id, sale_number, counterparty_name, total, paid_total, completed_at, created_at, layaways(id)')
      .eq('tenant_id', ctx.tenantId)
      .eq('sale_kind', 'layaway')
      .eq('status', 'completed')
      .not('legacy_ref', 'is', null)
      .is('deleted_at', null)
      .order('completed_at', { ascending: false })
      .limit(200)
    for (const s of imported ?? []) {
      if ((s.layaways ?? []).length > 0) continue
      list.push({
        id: s.id,
        layaway_number: s.sale_number ?? '',
        tracking_number: null,
        customer_id: null,
        customer_name: s.counterparty_name ?? '—',
        status: 'completed',
        total_due: toMoney(s.total),
        paid_total: toMoney(s.paid_total),
        balance_remaining: 0,
        first_payment_due: null,
        final_due_date: null,
        created_at: s.completed_at ?? s.created_at,
        href: `/pos/sales/${s.id}`,
        customer_href: null,
        imported: true,
        lightspeed_receipt: null,
      })
    }
    list.sort((a, b) => b.created_at.localeCompare(a.created_at))
    list.splice(200)
  }

  return (
    <LayawayListContent
      rows={list}
      statusFilter={statusFilter}
      dueWindow={dueWindow}
      customerFilter={customerFilter}
      search={search}
      counterReader={await counterReaderView(ctx.tenantId)}
      paymentTypes={await loadPaymentTypes(ctx.tenantId, { activeOnly: true })}
    />
  )
}
