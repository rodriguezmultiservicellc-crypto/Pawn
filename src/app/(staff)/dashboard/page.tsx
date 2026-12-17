import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import DashboardContent, {
  type DueSoonRow,
  type ActivityRow,
} from './content'
import { daysBetween, payoffBalance } from '@/lib/pawn/math'
import { loadDisplayPct, loadMetalsStrip } from '@/lib/spot-prices/strip'
import { loadPayAndSellRates } from '@/lib/metal-counter/rates'
import { loadPledgeAlert } from '@/lib/counts/server'
import { loadTenantRules } from '@/lib/jurisdictions/load'
import { chargeModelOf, dayStartInTimezone, todayInTimezone } from '@/lib/jurisdictions/rules'
import { allRows } from '@/lib/reports/all-rows'
import { loadLoanMoneyEvents } from '@/lib/pawn/load-money-events'
import { layawayIdOf, saleHref } from '@/lib/pos/sale-href'
import { myOpenCount } from '@/lib/clienteling/followups-server'
import { flyerState } from '@/lib/store/flyer'
import { createAdminClient } from '@/lib/supabase/admin'
import { billingStoreOf } from '@/lib/saas/plan-users-read'
import { cancelCountdown, type CancelCountdown } from '@/lib/saas/cancel-countdown'


export default async function DashboardPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')

  // Module gate for pawn / repair / retail cards.
  const { data: tenant } = await ctx.supabase
    .from('tenants')
    .select('has_pawn, has_repair, has_retail, has_clienteling, timezone, public_slug, public_landing_enabled, public_catalog_enabled')
    .eq('id', ctx.tenantId)
    .maybeSingle()
  const hasPawn = tenant?.has_pawn ?? false
  const hasRepair = tenant?.has_repair ?? false
  const hasRetail = tenant?.has_retail ?? false
  const tenantId: string = ctx.tenantId
  // The online store's buttons (QR flyer, public store): the store open to the
  // public + 'pos.sell' (the flyer page checks both again).
  const store = flyerState(tenant)
  const onlineStoreSlug = store.ok && ctx.can('pos.sell') ? store.slug : null
  // "Today" is the SHOP's day (rule 18), not the UTC date: after 7 PM
  // Eastern the UTC date is already tomorrow.
  const timezone = tenant?.timezone ?? 'UTC'
  const today = todayInTimezone(timezone)
  const todayStartIso = dayStartInTimezone(today, timezone)

  const NON_TERMINAL = ['active', 'extended', 'partial_paid'] as const

  // Library counts (always). RLS gates each query to the tenant.
  const [
    { count: customerCount },
    { count: bannedCount },
    { count: inventoryCount },
    { count: heldCount },
  ] = await Promise.all([
    ctx.supabase
      .from('customers')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', ctx.tenantId)
      .is('deleted_at', null),
    ctx.supabase
      .from('customers')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', ctx.tenantId)
      .is('deleted_at', null)
      .eq('is_banned', true),
    ctx.supabase
      .from('inventory_items')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', ctx.tenantId)
      .is('deleted_at', null)
      .eq('status', 'available'),
    ctx.supabase
      .from('inventory_items')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', ctx.tenantId)
      .is('deleted_at', null)
      .eq('status', 'held'),
  ])

  // Vault-audit alert (patches/0075): managers see unresolved missing
  // pledged items until someone resolves them. Not gated on has_pawn —
  // turning the module off never hides an existing obligation.
  const pledgeAlert =
    ctx.can('inventory.count_resolve')
      ? await loadPledgeAlert(ctx.supabase, [ctx.tenantId])
      : null

  // New paid online orders and charged-but-unfilled ones (patches/0078).
  const { count: onlineOrdersWaiting } = hasRetail
    ? await ctx.supabase
        .from('online_orders')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', ctx.tenantId)
        .in('status', ['paid', 'needs_refund'])
    : { count: 0 }

  // Sales CRM: my follow-ups due today or overdue (0 when the store or the person does not have it).
  const followupsDue =
    (tenant?.has_clienteling ?? false) && ctx.can('clienteling.use') ? await myOpenCount(tenantId, ctx.userId) : 0

  // Metals strip (brief Phase 4.4) — platform-wide feed, no tenant data.
  // Shown at the shop's display percent of spot (settings, 0083).
  // The calculator popup opens at the shop's buying rates (the same pay
  // rates Buy outright uses), not at the display percent.
  const [strip, { pay: payRates }] = await Promise.all([
    loadDisplayPct(ctx.supabase, ctx.tenantId).then(loadMetalsStrip),
    loadPayAndSellRates(ctx.tenantId),
  ])

  // ── Repair (gated) ─────────────────────────────────────────────────────────
  let readyForPickupCount = 0
  let repairsNeedPartsCount = 0
  let repairsPromisedToday = 0
  if (hasRepair) {
    const [{ count: r }, { count: np }, { count: pt }] = await Promise.all([
      ctx.supabase
        .from('repair_tickets')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', ctx.tenantId)
        .is('deleted_at', null)
        .eq('status', 'ready'),
      ctx.supabase
        .from('repair_tickets')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', ctx.tenantId)
        .is('deleted_at', null)
        .eq('status', 'needs_parts'),
      // "Today" card: open tickets promised for today.
      ctx.supabase
        .from('repair_tickets')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', ctx.tenantId)
        .is('deleted_at', null)
        .eq('promised_date', today)
        .not('status', 'in', '(picked_up,abandoned,voided)'),
    ])
    readyForPickupCount = r ?? 0
    repairsNeedPartsCount = np ?? 0
    repairsPromisedToday = pt ?? 0
  }

  // ── Retail (gated): today's money + recent sales for the activity feed ─────
  let todaySalesCount = 0
  let todayRevenue = 0
  type SaleFeedRow = {
    id: string
    layaways: { id: string } | Array<{ id: string }> | null
    sale_number: string | null
    total: number | string | null
    completed_at: string | null
  }
  let recentSales: SaleFeedRow[] = []
  if (hasRetail) {
    const [{ count: a }, { data: revRows }, { data: rs }] = await Promise.all([
      ctx.supabase
        .from('sales')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', ctx.tenantId)
        .is('deleted_at', null)
        .eq('status', 'completed')
        .gte('completed_at', todayStartIso),
      ctx.supabase
        .from('sales')
        .select('total')
        .eq('tenant_id', ctx.tenantId)
        .is('deleted_at', null)
        .eq('status', 'completed')
        .gte('completed_at', todayStartIso),
      ctx.supabase
        .from('sales')
        .select('id, sale_number, total, completed_at, layaways(id)')
        .eq('tenant_id', ctx.tenantId)
        .is('deleted_at', null)
        .eq('status', 'completed')
        .order('completed_at', { ascending: false })
        .limit(8),
    ])
    todaySalesCount = a ?? 0
    todayRevenue = (revRows ?? []).reduce(
      (sum, r) => sum + Number(r.total ?? 0),
      0,
    )
    recentSales = (rs ?? []) as unknown as SaleFeedRow[]
  }

  // ── Pawn (gated): book-driven money KPIs + due-soon list + recent events ───
  let activeLoanCount = 0
  let dueThisWeekCount = 0
  let overdueLoanCount = 0
  let loansDueToday = 0
  let onLoanNow = 0
  let interestDue7 = 0
  let overdueAtRisk = 0
  let loansDueSoon: DueSoonRow[] = []
  type LoanEventFeedRow = {
    id: string
    event_type: string
    amount: number | string | null
    occurred_at: string
    loan: {
      id: string
      ticket_number: string | null
      customer: { first_name: string; last_name: string } | null
    } | null
  }
  let recentLoanEvents: LoanEventFeedRow[] = []

  if (hasPawn) {
    type BookLoan = {
      id: string
      ticket_number: string | null
      principal: number | string
      interest_rate_monthly: number | string
      issue_date: string
      due_date: string
      min_monthly_charge: number | string | null
      customer: { first_name: string; last_name: string } | null
    }
    const [book, { data: evFeed }] = await Promise.all([
      // Every open loan, paged: the totals below add up the whole book and
      // the API stops at 1,000 rows without saying so (rule 22).
      allRows<BookLoan>('dashboard_loan_book', (from, to) =>
        ctx.supabase
          .from('loans')
          .select(
            `id, ticket_number, principal, interest_rate_monthly, issue_date,
             due_date, min_monthly_charge,
             customer:customers(first_name, last_name)`,
          )
          .eq('tenant_id', tenantId)
          .is('deleted_at', null)
          .in('status', NON_TERMINAL)
          .order('id')
          .range(from, to),
      ),
      ctx.supabase
        .from('loan_events')
        .select(
          `id, event_type, amount, occurred_at,
           loan:loans(id, ticket_number, customer:customers(first_name, last_name))`,
        )
        .eq('tenant_id', ctx.tenantId)
        .order('occurred_at', { ascending: false })
        .limit(8),
    ])
    recentLoanEvents = (evFeed ?? []) as unknown as LoanEventFeedRow[]
    activeLoanCount = book.length

    // Batched events for payoff math across the whole active book.
    const bookIds = book.map((l) => l.id)
    const eventsByLoan = await loadLoanMoneyEvents(ctx.supabase, bookIds)

    const charge = chargeModelOf(await loadTenantRules(ctx.supabase, ctx.tenantId))
    const withPayoff = book.map((l) => {
      const po = payoffBalance({
        charge,
        principal:
          typeof l.principal === 'string' ? parseFloat(l.principal) : l.principal,
        monthlyRate:
          typeof l.interest_rate_monthly === 'string'
            ? parseFloat(l.interest_rate_monthly)
            : l.interest_rate_monthly,
        issueDate: l.issue_date,
        today,
        events: eventsByLoan.get(l.id) ?? [],
        minMonthlyCharge:
          l.min_monthly_charge == null
            ? null
            : typeof l.min_monthly_charge === 'string'
            ? parseFloat(l.min_monthly_charge)
            : l.min_monthly_charge,
      })
      const d = daysBetween(today, l.due_date)
      return { l, po, d }
    })

    for (const { po, d } of withPayoff) {
      onLoanNow += po.principalOutstanding
      if (d === 0) loansDueToday += 1
      if (d < 0) {
        overdueLoanCount += 1
        overdueAtRisk += po.payoff
      } else if (d <= 7) {
        dueThisWeekCount += 1
        interestDue7 += po.interestOutstanding
      }
    }

    // Due-soon panel: overdue first, then soonest due, top 6.
    loansDueSoon = withPayoff
      .slice()
      .sort((a, b) => a.d - b.d)
      .slice(0, 6)
      .map(({ l, po, d }) => ({
        id: l.id,
        ticket_number: l.ticket_number ?? '',
        customer_name: l.customer
          ? `${l.customer.last_name}, ${l.customer.first_name}`
          : '—',
        due_date: l.due_date,
        days: d,
        payoff: po.payoff,
      }))
  }

  // ── Cross-module recent activity feed (sales + loan events) ────────────────
  const activity: ActivityRow[] = [
    ...recentSales.map((s) => ({
      id: `sale-${s.id}`,
      kind: 'sale' as const,
      title: s.sale_number ? `#${s.sale_number}` : 'Sale',
      subtitle: null as string | null,
      amount: s.total == null ? null : Number(s.total),
      occurredAt: s.completed_at ?? '',
      href: saleHref({ id: s.id, layaway_id: layawayIdOf(s.layaways) }),
    })),
    ...recentLoanEvents.map((e) => {
      const ticket = e.loan?.ticket_number ?? ''
      const who = e.loan?.customer
        ? `${e.loan.customer.last_name}, ${e.loan.customer.first_name}`
        : null
      const kind: ActivityRow['kind'] =
        e.event_type === 'issued'
          ? 'loan'
          : e.event_type === 'redemption'
          ? 'redeem'
          : 'pay'
      return {
        id: `loanev-${e.id}`,
        kind,
        title: ticket,
        subtitle: who,
        amount: e.amount == null ? null : Number(e.amount),
        occurredAt: e.occurred_at,
        href: e.loan ? `/pawn/${e.loan.id}` : '/pawn',
        eventType: e.event_type,
      }
    }),
  ]
    .sort((a, b) => (a.occurredAt < b.occurredAt ? 1 : a.occurredAt > b.occurredAt ? -1 : 0))
    .slice(0, 8)

  // A cancelled subscription: the days left, for the people who can keep it
  // (owner / chain admin). A chain's subscription is its HQ's. A failed read
  // shows no banner, never an error on the dashboard.
  let countdown: CancelCountdown | null = null
  if (ctx.tenantRole === 'owner' || ctx.tenantRole === 'chain_admin') {
    try {
      const admin = createAdminClient()
      const { data: sub, error: subErr } = await admin
        .from('tenant_subscriptions')
        .select('cancel_at_period_end, status, current_period_end, trial_ends_at')
        .eq('tenant_id', await billingStoreOf(ctx.tenantId, admin))
        .maybeSingle()
      if (subErr) throw new Error(subErr.message)
      countdown = cancelCountdown(sub, today, timezone)
    } catch (e) {
      console.error('[dashboard] cancel countdown', e instanceof Error ? e.message : e)
    }
  }

  return (
    <DashboardContent
      cancelCountdown={countdown}
      hasPawn={hasPawn}
      hasRepair={hasRepair}
      hasRetail={hasRetail}
      today={today}
      money={{
        todaySalesCount,
        todayRevenue,
        onLoanNow,
        interestDue7,
        dueThisWeekCount,
        overdueAtRisk,
        overdueLoanCount,
      }}
      attention={{
        dueThisWeekCount,
        overdueLoanCount,
        heldCount: heldCount ?? 0,
        readyForPickupCount,
        repairsNeedPartsCount,
      }}
      loansDueSoon={loansDueSoon}
      activity={activity}
      metalsStrip={strip}
      payRates={payRates}
      todayCard={{
        repairsPromised: repairsPromisedToday,
        pickupsReady: readyForPickupCount,
        loansDueToday,
      }}
      library={{
        customerCount: customerCount ?? 0,
        inventoryCount: inventoryCount ?? 0,
        bannedCount: bannedCount ?? 0,
      }}
      activeLoanCount={activeLoanCount}
      pledgeAlert={pledgeAlert}
      onlineOrdersWaiting={onlineOrdersWaiting ?? 0}
      followupsDue={followupsDue}
      onlineStoreSlug={onlineStoreSlug}
    />
  )
}
