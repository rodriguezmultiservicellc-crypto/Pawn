import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import SessionsContent, {
  type PosRecentClose,
  type PosRegisterCard,
  type PosHomeRecentSale,
  type SessionLayawayRow,
  type SessionPawnRow,
} from './content'
import type { LoanEventType, SaleKind, SaleStatus } from '@/types/database-aliases'
import { toMoney } from '@/lib/pos/cart'
import { createAdminClient } from '@/lib/supabase/admin'
import { loadOpenSessions, loadRegisters, loadSessionMoney } from '@/lib/pos/registers-server'
import { layawayIdOf } from '@/lib/pos/sale-href'
import { dayStartInTimezone, todayInTimezone } from '@/lib/jurisdictions/rules'
import { addDaysIso } from '@/lib/pawn/math'

type Name = { first_name: string; last_name: string } | null
const nameOf = (c: Name) => (c ? `${c.last_name}, ${c.first_name}` : null)

/**
 * /sessions — the registers (open / close, each drawer's money) and what
 * the shop did TODAY, in the shop's day: sales, layaway payments, pawn
 * tickets and pawn payments (Eddy, 2026-12-04; it was the POS page).
 * Any staff member, like the POS page was; open / close keep their own
 * checks. Sales + layaways need the retail module, pawns the pawn module.
 */
export default async function SessionsPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')

  // Module gate: a pawn-only shop has a pawn drawer too.
  const { data: tenant } = await ctx.supabase
    .from('tenants')
    .select('has_retail, has_pawn, timezone')
    .eq('id', ctx.tenantId)
    .maybeSingle()
  if (!tenant || (!tenant.has_retail && !tenant.has_pawn)) redirect('/dashboard')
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

  // Today, in the shop's day.
  const today = todayInTimezone(tenant.timezone)
  const fromIso = dayStartInTimezone(today, tenant.timezone)
  const toIso = dayStartInTimezone(addDaysIso(today, 1), tenant.timezone)

  const [salesRes, layawayRes, pawnRes] = await Promise.all([
    // Sales rung up today (a layaway shows with its payments below).
    tenant.has_retail
      ? ctx.supabase
          .from('sales')
          .select(
            `id, sale_number, sale_kind, status, total, paid_total, completed_at,
             created_at, customer_id, layaways(id),
             customer:customers(id, first_name, last_name)`,
          )
          .eq('tenant_id', tenantId)
          .neq('sale_kind', 'layaway')
          .is('deleted_at', null)
          .is('legacy_ref', null)
          .gte('created_at', fromIso)
          .lt('created_at', toIso)
          .order('created_at', { ascending: false })
          .limit(200)
      : Promise.resolve({ data: [], error: null }),
    // Layaway payments taken today (a new layaway's down payment included).
    tenant.has_retail
      ? ctx.supabase
          .from('layaway_payments')
          .select(
            `id, amount, payment_method, occurred_at, reverses_payment_id,
             layaway:layaways!layaway_id(id, layaway_number, created_at,
               customer:customers(first_name, last_name))`,
          )
          .eq('tenant_id', tenantId)
          .is('deleted_at', null)
          .is('legacy_ref', null)
          .gte('occurred_at', fromIso)
          .lt('occurred_at', toIso)
          .order('occurred_at', { ascending: false })
          .limit(200)
      : Promise.resolve({ data: [], error: null }),
    // Pawn tickets written and everything done on tickets today.
    tenant.has_pawn
      ? ctx.supabase
          .from('loan_events')
          .select(
            `id, event_type, amount, payment_method, occurred_at, reverses_event_id,
             loan:loans(id, ticket_number, customer:customers(first_name, last_name))`,
          )
          .eq('tenant_id', tenantId)
          .is('legacy_ref', null)
          .gte('occurred_at', fromIso)
          .lt('occurred_at', toIso)
          .order('occurred_at', { ascending: false })
          .limit(200)
      : Promise.resolve({ data: [], error: null }),
  ])
  for (const [what, res] of [['sales', salesRes], ['layaway_payments', layawayRes], ['loan_events', pawnRes]] as const) {
    if (res.error) console.error(`[sessions] ${what} read failed`, res.error.message)
  }
  const salesRows = salesRes.data

  type LayawayPay = {
    id: string
    amount: number | string
    payment_method: string
    occurred_at: string
    reverses_payment_id: string | null
    layaway: { id: string; layaway_number: string | null; created_at: string; customer: Name } | null
  }
  const layaways: SessionLayawayRow[] = ((layawayRes.data ?? []) as unknown as LayawayPay[]).map((p) => ({
    id: p.id,
    layaway_id: p.layaway?.id ?? null,
    layaway_number: p.layaway?.layaway_number ?? '',
    customer_name: nameOf(p.layaway?.customer ?? null),
    amount: toMoney(p.amount),
    method: p.payment_method,
    occurred_at: p.occurred_at,
    is_new: !!p.layaway && p.layaway.created_at >= fromIso,
    is_reversal: p.reverses_payment_id != null,
  }))

  type PawnEvent = {
    id: string
    event_type: LoanEventType
    amount: number | string | null
    payment_method: string | null
    occurred_at: string
    reverses_event_id: string | null
    loan: { id: string; ticket_number: string | null; customer: Name } | null
  }
  const pawns: SessionPawnRow[] = ((pawnRes.data ?? []) as unknown as PawnEvent[]).map((e) => ({
    id: e.id,
    loan_id: e.loan?.id ?? null,
    ticket_number: e.loan?.ticket_number ?? '',
    customer_name: nameOf(e.loan?.customer ?? null),
    kind: e.event_type,
    amount: e.amount == null ? null : toMoney(e.amount),
    method: e.payment_method,
    occurred_at: e.occurred_at,
    is_reversal: e.reverses_event_id != null,
  }))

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
    <SessionsContent
      registers={registerCards}
      recentCloses={recentCloses}
      todaySales={tenant.has_retail ? recent : null}
      todayLayaways={tenant.has_retail ? layaways : null}
      todayPawns={tenant.has_pawn ? pawns : null}
      timezone={tenant.timezone}
    />
  )
}
