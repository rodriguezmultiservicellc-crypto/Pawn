import { describe, expect, it } from 'vitest'
import { buildXpawnReport, xpawnCheckRows, type XpawnRunRow } from './xpawn-report'

const totals = { loans: 3, principal: 450.5, open_loans: 1, items: 4, events: 7, principal_paid: 300, interest_paid: 75.25, fees_paid: 0 }

const run: XpawnRunRow = {
  id: '86bc91ec-06e6-46ca-b6f0-9022d6ee501a',
  created_at: '2026-12-01T20:29:07Z',
  finished_at: '2026-12-01T20:41:22Z',
  source: { files: ['Tickets.xls', 'Items.xls', 'PawnPayments.xls'], tickets: 5, items: 6, payments: 9, orphan_items: 0, orphan_payments: 0 },
  skipped: { buy: 2, no_amount: 1 },
  skipped_open: [{ ticket: '8772', reason: 'no_amount' }],
  rate_approximated: 1,
  plan: {
    new: { loans: 3, items: 4, events: 7, principal: 450.5, open_loans: 1, open_principal: 100, by_status: { active: 1, redeemed: 2 }, first_issue: '2004-07-16', last_issue: '2026-12-01', renumbered: 0 },
    sync: { loans: 0, events: 0, money: 0, to_status: {} },
    flag_count: 0,
    missing: { tickets: 4, open_tickets: 0, customers: 1, list: [{ customer_key: 1, tickets: 4, open: 0, last_issue: '2024-05-03' }] },
    gone_from_files: 0,
  },
  result: { ok: true, expected: totals, actual: totals, status_differs: 0, counter: 15999, left_out_missing_customers: true, compliance_rows_written: 0 },
}

describe('xPawn import report', () => {
  it('compares the files with the database line by line', () => {
    const rows = xpawnCheckRows({ ...run.result, actual: { ...totals, fees_paid: 1 } })
    expect(rows).toHaveLength(8)
    expect(rows[0]).toEqual({ label: 'Tickets', files: '3', db: '3', match: true })
    expect(rows.find((r) => r.label === 'Interest paid')?.files).toBe('$75.25')
    expect(rows.find((r) => r.label === 'Fees paid')?.match).toBe(false)
  })

  it('prints what was left out, the range and the next ticket', () => {
    const d = buildXpawnReport(run, { shopName: 'Shop', timeZone: 'America/New_York', ranBy: 'Eddy', printedOn: '2026-12-01' })
    expect(d.range).toEqual({ from: '07/16/2004', to: '12/01/2026' })
    const lines = d.sections!.flatMap((s) => s.lines)
    expect(lines).toContainEqual({ label: 'Left out: customer not in Sol Jewelry Suite', value: '4 tickets of 1 customer(s) (0 open)' })
    expect(lines).toContainEqual({ label: 'Next new pawn ticket', value: 'PT-016000' })
    expect(lines).toContainEqual({ label: '   Open ticket 8772 skipped', value: 'Tickets with no amount' })
    expect(lines.find((l) => l.label === 'Finished')?.value).toBe('12/01/2026, 3:41 PM')
    expect(d.totals?.[3].value).toBe('MATCHES FILES')
  })
})
