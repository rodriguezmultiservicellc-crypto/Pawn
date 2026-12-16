/**
 * The printed report of one xPawn pawn-ticket import (Settings > Import >
 * xPawn > Pawn tickets → "Print report"). Built only from what the run kept
 * in xpawn_import_runs (patches/0161) — the files' totals, the plan and the
 * check against the database — so it can be printed again any time later.
 * Staff document, English like the other report PDFs.
 */

import type { ReportPdfColumn, ReportPdfData } from '@/lib/pdf/reports/ReportPDF'
import { formatTicketNumber } from '@/lib/pawn/ticket-number'
import type { XpawnPlan, XpawnStatus, XpawnTotals } from './xpawn-plan'

export type XpawnRunRow = {
  id: string
  created_at: string
  finished_at: string | null
  source: XpawnPlan['source']
  skipped: XpawnPlan['skipped']
  skipped_open: XpawnPlan['skipped_open']
  rate_approximated: number
  plan: Pick<XpawnPlan, 'new' | 'sync' | 'flag_count' | 'missing' | 'gone_from_files'> | null
  result: {
    ok: boolean
    expected: XpawnTotals
    actual: XpawnTotals
    status_differs: number
    counter: number | null
    left_out_missing_customers?: boolean
    compliance_rows_written?: number
  }
}

export type XpawnCheckRow = { label: string; files: string; db: string; match: boolean }

const STATUS_LABEL: Record<XpawnStatus, string> = {
  active: 'Active',
  extended: 'Extended',
  partial_paid: 'Partly paid',
  redeemed: 'Redeemed',
  forfeited: 'Forfeited',
  voided: 'Voided',
}

const SKIP_LABEL: Record<string, string> = {
  buy: 'Buys (xPawn ticket type 0 — not pawns, not imported)',
  no_amount: 'Tickets with no amount',
  test_customer: 'Test customer tickets',
  bad_date: 'Tickets with an unreadable date',
}

const num = (n: number | null | undefined) => (n ?? 0).toLocaleString('en-US')
const money = (n: number | null | undefined) =>
  (n ?? 0).toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 })

/** 'YYYY-MM-DD' → 'MM/DD/YYYY' (no time zone shift: it is already the shop's day). */
function day(d: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d ?? '')
  return m ? `${m[2]}/${m[3]}/${m[1]}` : '—'
}

function moment(iso: string | null, timeZone: string): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleString('en-US', {
    timeZone,
    year: 'numeric', month: '2-digit', day: '2-digit', hour: 'numeric', minute: '2-digit',
  })
}

const CHECKS: Array<[string, keyof XpawnTotals, 'n' | '$']> = [
  ['Tickets', 'loans', 'n'],
  ['Open tickets', 'open_loans', 'n'],
  ['Items', 'items', 'n'],
  ['Payments and events', 'events', 'n'],
  ['Lent', 'principal', '$'],
  ['Principal paid', 'principal_paid', '$'],
  ['Interest paid', 'interest_paid', '$'],
  ['Fees paid', 'fees_paid', '$'],
]

const COLUMNS: ReadonlyArray<ReportPdfColumn<XpawnCheckRow>> = [
  { header: 'CHECKED', width: '40%', cell: (r) => r.label },
  { header: 'XPAWN FILES', width: '22%', align: 'right', mono: true, cell: (r) => r.files },
  { header: 'SOL PAWN', width: '22%', align: 'right', mono: true, cell: (r) => r.db },
  { header: 'MATCH', width: '16%', align: 'right', cell: (r) => (r.match ? 'Yes' : 'NO') },
]

export function xpawnCheckRows(result: XpawnRunRow['result']): XpawnCheckRow[] {
  return CHECKS.map(([label, key, kind]) => {
    const f = kind === '$' ? money : num
    return { label, files: f(result.expected[key]), db: f(result.actual[key]), match: result.expected[key] === result.actual[key] }
  })
}

export function buildXpawnReport(
  run: XpawnRunRow,
  opts: { shopName: string; timeZone: string; ranBy: string | null; printedOn: string },
): ReportPdfData<XpawnCheckRow> {
  const r = run.result
  const plan = run.plan
  const created = plan?.new
  const src = run.source ?? {}

  const files = (src.files ?? []).join(', ') || '—'
  const sections: NonNullable<ReportPdfData<XpawnCheckRow>['sections']>[number][] = [
    {
      heading: 'Import',
      lines: [
        { label: 'Started', value: moment(run.created_at, opts.timeZone) },
        { label: 'Finished', value: moment(run.finished_at, opts.timeZone) },
        { label: 'Run by', value: opts.ranBy ?? '—' },
        { label: 'Files', value: files },
        { label: 'Rows read (Tickets / Items / PawnPayments)', value: `${num(src.tickets)} / ${num(src.items)} / ${num(src.payments)}` },
        { label: 'Items / payments with no ticket', value: `${num(src.orphan_items)} / ${num(src.orphan_payments)}` },
        { label: 'Run ID', value: run.id },
      ],
    },
  ]

  if (created) {
    const statuses = (Object.keys(STATUS_LABEL) as XpawnStatus[])
      .filter((s) => (created.by_status[s] ?? 0) > 0)
      .map((s) => ({ label: STATUS_LABEL[s], value: num(created.by_status[s]) }))
    sections.push({
      heading: 'Tickets added',
      lines: [
        { label: 'Tickets', value: num(created.loans) },
        { label: 'Issued between', value: `${day(created.first_issue)} – ${day(created.last_issue)}` },
        { label: 'Open tickets / still lent', value: `${num(created.open_loans)} / ${money(created.open_principal)}` },
        ...statuses,
        { label: 'Given a new number (number used twice in xPawn)', value: num(created.renumbered) },
      ],
    })
  }

  if (plan) {
    sections.push({
      heading: 'Tickets already in Sol Jewelry Suite',
      lines: [
        { label: 'Brought up to date from the files', value: num(plan.sync.loans) },
        { label: 'New payments added to them', value: `${num(plan.sync.events)} (${money(plan.sync.money)})` },
        { label: 'Flagged, left as they are (changed in Sol Jewelry Suite)', value: num(plan.flag_count) },
        { label: 'In Sol Jewelry Suite but gone from the files', value: num(plan.gone_from_files) },
      ],
    })
  }

  const notImported: Array<{ label: string; value: string }> = Object.entries(run.skipped ?? {})
    .filter(([, n]) => (n ?? 0) > 0)
    .map(([k, n]) => ({ label: SKIP_LABEL[k] ?? k, value: num(n) }))
  if (plan && plan.missing.tickets > 0) {
    notImported.push({
      label: r.left_out_missing_customers
        ? 'Left out: customer not in Sol Jewelry Suite'
        : 'Waiting: customer not in Sol Jewelry Suite',
      value: `${num(plan.missing.tickets)} tickets of ${num(plan.missing.customers)} customer(s) (${num(plan.missing.open_tickets)} open)`,
    })
    for (const m of plan.missing.list ?? []) {
      notImported.push({
        label: `   xPawn customer #${m.customer_key}`,
        value: `${num(m.tickets)} tickets, ${num(m.open)} open, last ${day(m.last_issue)}`,
      })
    }
  }
  for (const s of run.skipped_open ?? []) {
    notImported.push({ label: `   Open ticket ${s.ticket} skipped`, value: SKIP_LABEL[s.reason] ?? s.reason })
  }
  sections.push({ heading: 'Not imported', lines: notImported.length > 0 ? notImported : [{ label: 'Nothing', value: '—' }] })

  sections.push({
    heading: 'Notes',
    lines: [
      { label: 'Rate above the state cap, set to the cap', value: num(run.rate_approximated) },
      { label: 'Police report rows written', value: `${num(r.compliance_rows_written ?? 0)} (xPawn already reported them)` },
      { label: 'Ticket status different from the files', value: num(r.status_differs) },
      { label: 'Next new pawn ticket', value: r.counter != null ? formatTicketNumber('loan_ticket', r.counter + 1) : '—' },
    ],
  })

  return {
    title: 'xPawn Pawn Ticket Import',
    subtitle: r.ok
      ? 'Checked: the database holds exactly what the files say.'
      : 'CHECK FAILED: the database does not match the files. Do not use these tickets until this is looked at.',
    tenantLabel: opts.shopName,
    range: { from: day(created?.first_issue), to: day(created?.last_issue) },
    printedOn: opts.printedOn,
    totals: [
      { label: 'TICKETS', value: num(r.actual.loans) },
      { label: 'OPEN', value: num(r.actual.open_loans) },
      { label: 'LENT', value: money(r.actual.principal) },
      { label: 'RESULT', value: r.ok ? 'MATCHES FILES' : 'MISMATCH' },
    ],
    columns: COLUMNS,
    rows: xpawnCheckRows(r),
    emptyMessage: '—',
    footerNote: `${opts.shopName} · xPawn import ${run.id.slice(0, 8)}`,
    sections,
  }
}
