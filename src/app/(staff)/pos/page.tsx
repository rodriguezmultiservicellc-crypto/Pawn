import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import PosHomeContent, {
  type PosRecentClose,
  type PosRegisterCard,
  type PosHomeRecentSale,
} from './content'
import type { SaleKind, SaleStatus } from '@/types/database-aliases'
import { toMoney } from '@/lib/pos/cart'
import { createAdminClient } from '@/lib/supabase/admin'
import { loadOpenSessions, loadRegisters, loadSessionMoney } from '@/lib/pos/registers-server'
import { layawayIdOf } from '@/lib/pos/sale-href'

export default async function PosHomePage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')

  // Module gate.
  const { data: tenant } = await ctx.supabase
    .from('tenants')
    .select('has_retail, timezone')
    .eq('id', ctx.tenantId)
    .maybeSingle()
  if (!tenant?.has_retail) redirect('/dashboard')
  // Registers are read with the service role below: staff only, first.
  if (!ctx.tenantRole || ctx.tenantRole === 'client') redirect('/dashboard')

  // The shop's registers, each with its open drawer's money (patches/0189):
  // only the register's own sources, the same numbers its close will use.
  const tenantId: string = ctx.tenantId
  const [registers, openSessions] = await Promise.all([loadRegisters(tenantId), loadOpenSessions(tenantId)])
  const admin = createAdminClient()
  const { data: closedRows } = await admin
    .from('register_sessions')
    .select('id, register_id, closure_number, closed_at, closing_float, cash_variance')
    .eq('tenant_id', tenantId)
    .eq('status', 'closed')
    .is('deleted_at', null)
    .order('closed_at', { ascending: false })
    .limit(30)

  const registerCards: PosRegisterCard[] = await Promise.all(
    registers
      .filter((r) => r.is_active)
      .map(async (r) => {
        const s = openSessions.get(r.id) ?? null
        const last = (closedRows ?? []).find((c) => c.register_id === r.id) ?? null
        let open: PosRegisterCard['open'] = null
        if (s) {
          const money = await loadSessionMoney({
            tenantId,
            sources: r.cash_sources,
            openedAt: s.opened_at,
            closedAt: null,
            openingCash: s.opening_cash,
          })
          open = {
            session_id: s.id,
            opened_at: s.opened_at,
            opening_cash: s.opening_cash,
            cash: money.tenders.cash,
            expected: money.expected,
          }
        }
        return {
          id: r.id,
          name: r.name,
          sources: r.cash_sources,
          open,
          last_float: last?.closing_float == null ? 0 : toMoney(last.closing_float),
        }
      }),
  )
  const registerNames = new Map(registers.map((r) => [r.id, r.name]))
  const recentCloses: PosRecentClose[] = (closedRows ?? []).slice(0, 10).map((c) => ({
    session_id: c.id,
    register_name: registerNames.get(c.register_id) ?? '',
    closure_number: c.closure_number,
    closed_at: c.closed_at,
    variance: c.cash_variance == null ? null : toMoney(c.cash_variance),
  }))

  // Today's sales — last 25.
  const { data: salesRows } = await ctx.supabase
    .from('sales')
    .select(
      `id, sale_number, sale_kind, status, total, paid_total, completed_at,
       created_at, customer_id, layaways(id),
       customer:customers(id, first_name, last_name)`,
    )
    .eq('tenant_id', ctx.tenantId)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .limit(25)

  const recent: PosHomeRecentSale[] = (salesRows ?? []).map((s) => {
    const c = (s as unknown as {
      customer: { id: string; first_name: string; last_name: string } | null
    }).customer
    return {
      id: s.id,
      layaway_id: layawayIdOf(s.layaways),
      sale_number: s.sale_number ?? '',
      sale_kind: (s.sale_kind ?? 'retail') as SaleKind,
      status: s.status as SaleStatus,
      total: toMoney(s.total),
      paid_total: toMoney(s.paid_total),
      completed_at: s.completed_at,
      created_at: s.created_at,
      customer_id: s.customer_id,
      customer_name: c ? `${c.last_name}, ${c.first_name}` : null,
    }
  })

  return (
    <PosHomeContent
      registers={registerCards}
      recentCloses={recentCloses}
      recentSales={recent}
      timezone={tenant.timezone}
    />
  )
}
