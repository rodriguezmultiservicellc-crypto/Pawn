import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { createAdminClient } from '@/lib/supabase/admin'
import { requireStaff } from '@/lib/supabase/guards'
import PawnContent, { type PawnListRow, type PawnStats } from './content'
import type { LoanStatus } from '@/types/database-aliases'
import { customerSearchFilters } from '@/lib/customers/search'
import { containsPattern, mergeNewest } from '@/lib/search/merge'
import { loadTenantRules } from '@/lib/jurisdictions/load'
import { chargeModelOf, todayInTimezone } from '@/lib/jurisdictions/rules'
import { loadLoanMoneyEvents } from '@/lib/pawn/load-money-events'
import { loadTagTemplates } from '@/lib/labels/load'
import { templateChoices } from '@/lib/labels/templates'
import { counterReaderView } from '@/lib/pos/reader-server'
import {
  addDaysIso,
  daysBetween,
  appliedPayments,
  payoffBalance,
} from '@/lib/pawn/math'

type SearchParams = Promise<{
  q?: string
  status?: string
  due?: string
  customer?: string
  /** A ticket just issued (createLoanAction): ask to print it. */
  print?: string
}>

const NON_TERMINAL_STATUSES: ReadonlyArray<LoanStatus> = [
  'active',
  'extended',
  'partial_paid',
]

export default async function PawnListPage(props: {
  searchParams: SearchParams
}) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')

  const tenantId: string = ctx.tenantId

  // The person (staff of this store, rule 10), the module gate (rule 16) and
  // the store's rules, together. Everything after reads with the SERVICE ROLE,
  // filtered to this store (rule 53): through the staff sign-in every row of a
  // count or a name search went through the row checks — a search for one
  // word took ~0.5 s and each status count ~0.3 s (Eddy, 2026-12-17: "the
  // pawn list screen is slow"). The guard comes FIRST.
  const [, { data: tenant }, rules] = await Promise.all([
    requireStaff(tenantId),
    ctx.supabase.from('tenants').select('has_pawn').eq('id', tenantId).maybeSingle(),
    // The shop's day, not UTC's: in the evening UTC is already tomorrow, and a
    // loan due today would be listed as overdue hours early.
    loadTenantRules(ctx.supabase, tenantId),
  ])
  if (!tenant?.has_pawn) redirect('/dashboard')
  const db = createAdminClient()

  const params = await props.searchParams
  const q = (params.q ?? '').trim()
  // No tab picked = Active, with or without a search (Eddy, 2026-11-24: a
  // name search starts on the customer's open tickets). The "All" tab
  // widens it to every status.
  const statusFilter = (params.status ?? 'active') as LoanStatus | 'all' | 'dueSoon' | 'policeHold'
  const dueWindow = (params.due ?? 'all') as
    | 'all'
    | 'overdue'
    | 'dueSoon7'
    | 'dueSoon14'
  const customerFilter = (params.customer ?? '').trim()

  const today = todayInTimezone(rules.timezone)
  const charge = chargeModelOf(rules)
  const in7 = addDaysIso(today, 7)
  const in14 = addDaysIso(today, 14)

  const LOAN_COLUMNS = `id, ticket_number, customer_id, principal, interest_rate_monthly,
       min_monthly_charge, term_days, issue_date, due_date, status,
       is_printed, created_at`
  const CUSTOMER_COLUMNS = 'id, first_name, last_name, phone'
  type ListedCustomer = { first_name: string; last_name: string; phone: string | null }
  type ListedLoan = {
    id: string
    ticket_number: string | null
    customer_id: string
    principal: number | string
    interest_rate_monthly: number | string
    min_monthly_charge: number | string | null
    term_days: number
    issue_date: string
    due_date: string
    status: string
    is_printed: boolean
    created_at: string
    customer: ListedCustomer | null
  }

  // Active police holds (patches/0157): few per shop, so all of them; the
  // table has RLS on with no policy — read with the service role.
  const { data: holds } = await db
    .from('loan_police_holds')
    .select('loan_id, agency, badge_number')
    .eq('tenant_id', tenantId)
    .is('released_at', null)
  const holdByLoan = new Map<string, string>()
  for (const h of holds ?? []) {
    const label = `${h.agency} · #${h.badge_number}`
    holdByLoan.set(h.loan_id, holdByLoan.has(h.loan_id) ? `${holdByLoan.get(h.loan_id)}; ${label}` : label)
  }

  /** The list query with the tab, due-date and customer filters applied. */
  const listQuery = (select: string) => {
    let query = db
      .from('loans')
      .select(select)
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .limit(200)

    // Status filter — special "active" pseudostatus = active|extended|partial_paid.
    if (statusFilter === 'active') {
      query = query.in('status', NON_TERMINAL_STATUSES)
    } else if (
      statusFilter === 'redeemed' ||
      statusFilter === 'forfeited' ||
      statusFilter === 'voided' ||
      statusFilter === 'extended' ||
      statusFilter === 'partial_paid'
    ) {
      query = query.eq('status', statusFilter)
    }
    // 'all' / 'dueSoon' fall through to no .eq() and rely on dueWindow.
    // 'policeHold': the tickets with an active police hold (patches/0157).
    if (statusFilter === 'policeHold') {
      query = query.in('id', holdByLoan.size > 0 ? [...holdByLoan.keys()] : ['00000000-0000-0000-0000-000000000000'])
    }

    // Due-date window filter.
    if (dueWindow === 'overdue') {
      query = query.lt('due_date', today).in('status', NON_TERMINAL_STATUSES)
    } else if (dueWindow === 'dueSoon7') {
      query = query.gte('due_date', today).lte('due_date', in7).in('status', NON_TERMINAL_STATUSES)
    } else if (dueWindow === 'dueSoon14') {
      query = query.gte('due_date', today).lte('due_date', in14).in('status', NON_TERMINAL_STATUSES)
    }

    if (customerFilter) query = query.eq('customer_id', customerFilter)
    return query
  }

  // Search: a ticket number OR the customer (name or phone). The customer is
  // in another table, so these are two queries, merged. (Asking the database
  // for the ticket number first and matching names afterwards — the earlier
  // behaviour — could never find a customer by name.)
  const loadList = async (): Promise<ListedLoan[]> => {
    if (!q) {
      const { data } = await listQuery(`${LOAN_COLUMNS}, customer:customers(${CUSTOMER_COLUMNS})`)
      return (data ?? []) as unknown as ListedLoan[]
    }
    let byCustomer = listQuery(`${LOAN_COLUMNS}, customers!inner(${CUSTOMER_COLUMNS})`)
    // One filter per word, ANDed: "luis perez" and "Perez, Luis" both work.
    for (const filter of customerSearchFilters(q, ['first_name', 'last_name', 'phone'])) {
      byCustomer = byCustomer.or(filter, { referencedTable: 'customers' })
    }
    const [byTicket, byName] = await Promise.all([
      listQuery(`${LOAN_COLUMNS}, customer:customers(${CUSTOMER_COLUMNS})`).ilike('ticket_number', containsPattern(q)),
      byCustomer,
    ])
    return mergeNewest(
      (byTicket.data ?? []) as unknown as ListedLoan[],
      ((byName.data ?? []) as unknown as Array<ListedLoan & { customers: ListedCustomer | null }>).map((l) => ({
        ...l,
        customer: l.customers,
      })),
    ).slice(0, 200)
  }

  const since30 = addDaysIso(today, -30)
  const printId = (params.print ?? '').trim()
  // Everything this page shows that does not depend on another read, at once:
  // the list, the chip counts, the stats strip's book, the print prompt, the reader.
  const [
    loans,
    { count: countActive },
    { count: countOverdue },
    { count: countDueSoon7 },
    { count: countRedeemed },
    { count: countForfeited },
    { count: countVoided },
    { data: activeBook },
    { data: redeemed30 },
    { data: toPrint },
    counterReader,
  ] = await Promise.all([
    loadList(),
    db
      .from('loans')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', ctx.tenantId)
      .is('deleted_at', null)
      .in('status', NON_TERMINAL_STATUSES),
    db
      .from('loans')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', ctx.tenantId)
      .is('deleted_at', null)
      .in('status', NON_TERMINAL_STATUSES)
      .lt('due_date', today),
    db
      .from('loans')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', ctx.tenantId)
      .is('deleted_at', null)
      .in('status', NON_TERMINAL_STATUSES)
      .gte('due_date', today)
      .lte('due_date', in7),
    db
      .from('loans')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', ctx.tenantId)
      .is('deleted_at', null)
      .eq('status', 'redeemed'),
    db
      .from('loans')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', ctx.tenantId)
      .is('deleted_at', null)
      .eq('status', 'forfeited'),
    db
      .from('loans')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', ctx.tenantId)
      .is('deleted_at', null)
      .eq('status', 'voided'),
    // ── Book-wide stats strip (independent of the active filter) ─────────────
    db
      .from('loans')
      .select('id, principal, interest_rate_monthly, issue_date, due_date, min_monthly_charge')
      .eq('tenant_id', ctx.tenantId)
      .is('deleted_at', null)
      .in('status', NON_TERMINAL_STATUSES)
      .limit(1000),
    db
      .from('loans')
      .select('id')
      .eq('tenant_id', ctx.tenantId)
      .is('deleted_at', null)
      .eq('status', 'redeemed')
      .gte('updated_at', since30)
      .limit(1000),
    // Just issued: offer to print it — only while it is not printed yet, so a
    // reload or Back after printing never asks again.
    /^[0-9a-f-]{36}$/i.test(printId)
      ? db
          .from('loans')
          .select('id, ticket_number, is_printed')
          .eq('tenant_id', ctx.tenantId)
          .eq('id', printId)
          .is('deleted_at', null)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    counterReaderView(tenantId),
  ])

  // Loan-math fields kept per id so payoff can be recomputed during enrichment.
  type LoanMathFields = {
    principal: number | string
    interest_rate_monthly: number | string
    issue_date: string
    min_monthly_charge: number | string | null
  }
  const mathById = new Map<string, LoanMathFields>()

  const rows: PawnListRow[] = loans.map((l) => {
    const c = l.customer
    const lm: LoanMathFields = l
    mathById.set(l.id, {
      principal: lm.principal,
      interest_rate_monthly: lm.interest_rate_monthly,
      issue_date: lm.issue_date,
      min_monthly_charge: lm.min_monthly_charge,
    })
    return {
      id: l.id,
      ticket_number: l.ticket_number ?? '',
      customer_id: l.customer_id,
      customer_name: c ? `${c.last_name}, ${c.first_name}` : '—',
      customer_phone: c?.phone ?? null,
      principal: l.principal,
      interest_rate_monthly: l.interest_rate_monthly,
      term_days: l.term_days,
      issue_date: l.issue_date,
      due_date: l.due_date,
      status: l.status as LoanStatus,
      is_printed: l.is_printed,
      created_at: l.created_at,
      collateral_label: null,
      collateral_extra: 0,
      payoff: null,
      accrued_interest: null,
      pay: null,
      police_hold: null,
    }
  })

  for (const r of rows) r.police_hold = holdByLoan.get(r.id) ?? null

  type ActiveLoan = {
    id: string
    principal: number | string
    interest_rate_monthly: number | string
    issue_date: string
    due_date: string
    min_monthly_charge: number | string | null
  }
  const activeLoans = (activeBook ?? []) as unknown as ActiveLoan[]
  const redeemedIds = (redeemed30 ?? []).map((r) => r.id)

  // Single batched events fetch for every loan we need payoff/interest on:
  // the displayed rows + the active book + redeemed-in-30-days.
  const eventLoanIds = Array.from(
    new Set<string>([
      ...rows.map((r) => r.id),
      ...activeLoans.map((l) => l.id),
      ...redeemedIds,
    ]),
  )

  // The events (every payoff) and the collateral summary (first description
  // + extra count) for the displayed rows, at once.
  const [eventsByLoan, { data: collatRows }] = await Promise.all([
    loadLoanMoneyEvents(db, eventLoanIds, tenantId),
    rows.length
      ? db
          .from('loan_collateral_items')
          .select('loan_id, description, position')
          .eq('tenant_id', tenantId)
          .in(
            'loan_id',
            rows.map((r) => r.id),
          )
          .is('deleted_at', null)
          .order('position', { ascending: true })
      : Promise.resolve({ data: [] }),
  ])
  const collateralByLoan = new Map<
    string,
    { label: string; extra: number }
  >()
  for (const cRow of (collatRows ?? []) as unknown as {
    loan_id: string
    description: string | null
  }[]) {
    const cur = collateralByLoan.get(cRow.loan_id)
    if (cur) cur.extra += 1
    else
      collateralByLoan.set(cRow.loan_id, {
        label: cRow.description ?? '—',
        extra: 0,
      })
  }

  // Enrich displayed rows with collateral label + payoff (open loans only).
  const TERMINAL: ReadonlyArray<LoanStatus> = ['redeemed', 'forfeited', 'voided']
  for (const r of rows) {
    const summary = collateralByLoan.get(r.id)
    if (summary) {
      r.collateral_label = summary.label
      r.collateral_extra = summary.extra
    }
    if (!TERMINAL.includes(r.status)) {
      const m = mathById.get(r.id)
      if (m) {
        const po = payoffBalance({
          principal: typeof m.principal === 'string' ? parseFloat(m.principal) : m.principal,
          monthlyRate:
            typeof m.interest_rate_monthly === 'string'
              ? parseFloat(m.interest_rate_monthly)
              : m.interest_rate_monthly,
          issueDate: m.issue_date,
          today,
          charge,
          events: eventsByLoan.get(r.id) ?? [],
          minMonthlyCharge:
            m.min_monthly_charge == null
              ? null
              : typeof m.min_monthly_charge === 'string'
              ? parseFloat(m.min_monthly_charge)
              : m.min_monthly_charge,
        })
        r.payoff = po.payoff
        // What Payment / Extend needs to open right on the list.
        r.pay = {
          principal: po.principal,
          monthlyRate:
            typeof m.interest_rate_monthly === 'string'
              ? parseFloat(m.interest_rate_monthly)
              : m.interest_rate_monthly,
          minMonthlyCharge:
            m.min_monthly_charge == null
              ? null
              : typeof m.min_monthly_charge === 'string'
                ? parseFloat(m.min_monthly_charge)
                : m.min_monthly_charge,
          issueDate: m.issue_date,
          events: eventsByLoan.get(r.id) ?? [],
        }
        r.accrued_interest = po.interestOutstanding
      }
    }
  }

  // Aggregate the stats strip from the active book + redeemed-30d.
  let onLoanNow = 0
  let dueSoonCount = 0
  let dueSoonValue = 0
  let overdueCount = 0
  let overdueValue = 0
  for (const l of activeLoans) {
    const po = payoffBalance({
      principal: typeof l.principal === 'string' ? parseFloat(l.principal) : l.principal,
      monthlyRate:
        typeof l.interest_rate_monthly === 'string'
          ? parseFloat(l.interest_rate_monthly)
          : l.interest_rate_monthly,
      issueDate: l.issue_date,
      today,
      charge,
      events: eventsByLoan.get(l.id) ?? [],
      minMonthlyCharge:
        l.min_monthly_charge == null
          ? null
          : typeof l.min_monthly_charge === 'string'
          ? parseFloat(l.min_monthly_charge)
          : l.min_monthly_charge,
    })
    onLoanNow += po.principalOutstanding
    const d = daysBetween(today, l.due_date)
    if (d < 0) {
      overdueCount += 1
      overdueValue += po.payoff
    } else if (d <= 7) {
      dueSoonCount += 1
      dueSoonValue += po.payoff
    }
  }

  let redeemedInterest = 0
  for (const id of redeemedIds) {
    redeemedInterest += appliedPayments(eventsByLoan.get(id) ?? []).interestApplied
  }

  const stats: PawnStats = {
    onLoanNow,
    activeCount: activeLoans.length,
    dueSoonCount,
    dueSoonValue,
    overdueCount,
    overdueValue,
    redeemedCount: redeemedIds.length,
    redeemedInterest,
  }

  return (
    <PawnContent
      printPrompt={
        toPrint && !toPrint.is_printed
          ? {
              loanId: toPrint.id,
              ticketNumber: toPrint.ticket_number ?? '',
              envelopeChoices: templateChoices(await loadTagTemplates(ctx.supabase, ctx.tenantId), 'pawn'),
            }
          : null
      }
      rows={rows}
      query={q}
      statusFilter={statusFilter}
      dueWindow={dueWindow}
      customerFilter={customerFilter}
      counts={{
        active: countActive ?? 0,
        overdue: countOverdue ?? 0,
        dueSoon7: countDueSoon7 ?? 0,
        redeemed: countRedeemed ?? 0,
        forfeited: countForfeited ?? 0,
        voided: countVoided ?? 0,
        policeHold: holdByLoan.size,
      }}
      stats={stats}
      today={today}
      counterReader={counterReader}
      canPrincipalFirst={ctx.can('pawn.principal_first')}
      canGiveFreeTime={ctx.can('pawn.free_time')}
      charge={charge}
    />
  )
}
