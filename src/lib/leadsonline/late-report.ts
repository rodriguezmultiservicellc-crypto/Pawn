import 'server-only'

import { createAdminClient } from '@/lib/supabase/admin'
import { PLEDGOR_SNAPSHOT_COLUMNS, pledgorSnapshot, type PledgorSnapshotSource } from '@/lib/compliance/pledgor-snapshot'
import { collateralSnapshot } from '@/lib/pawn/collateral-snapshot'
import { addDaysIso } from '@/lib/pawn/math'
import { shopDateTime } from '@/lib/compliance/police-report/formats/fl-leadsonline-xml'
import type { CollateralItemInput } from '@/lib/validations/loan'
import type { Json } from '@/types/database'
import { importedClerk, lateReportState, snapshotNumber, type LateReportState } from './late-report-plan'

/**
 * Report late an imported pawn ticket the old program never uploaded
 * (Eddy, 2026-12-03; rule 22 exception). Writes the ticket's police intake
 * row AFTER the fact — dated to when the ticket was written, so LeadsOnline
 * files it on its real day — from the ticket as imported and the customer as
 * on file now. Sending is then the normal path (sendTicketsToLeadsOnline).
 * Callers guard the role first; everything here uses the service role.
 */

export type LateReportRow = {
  ticketNumber: string
  state: LateReportState
  loanId: string | null
  /** When it was written, shop time ("YYYY-MM-DD HH:MM"). */
  writtenAt: string | null
  status: string | null
  principal: number | null
  customerName: string | null
}

type LoanRow = {
  id: string
  ticket_number: string
  legacy_ref: string | null
  status: string
  principal: number | string
  issue_date: string
  term_days: number
  created_at: string
  notes: string | null
  customer_id: string
  customer: { first_name: string; last_name: string } | null
}

async function loadLoans(tenantId: string, numbers: ReadonlyArray<string>) {
  const admin = createAdminClient()
  const { data: loans, error } = await admin
    .from('loans')
    .select('id, ticket_number, legacy_ref, status, principal, issue_date, term_days, created_at, notes, customer_id, customer:customers(first_name, last_name)')
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .in('ticket_number', [...numbers])
  if (error) throw new Error(`late_report_read: ${error.message}`)
  const rows = (loans ?? []) as unknown as LoanRow[]
  const ids = rows.map((l) => l.id)
  const { data: intake, error: iErr } = ids.length
    ? await admin
        .from('compliance_log')
        .select('source_id')
        .eq('tenant_id', tenantId)
        .eq('source_table', 'loans')
        .eq('event_type', 'pawn_intake')
        .in('source_id', ids)
    : { data: [] as Array<{ source_id: string }>, error: null }
  if (iErr) throw new Error(`late_report_read: ${iErr.message}`)
  return { rows, reported: new Set((intake ?? []).map((r) => r.source_id)) }
}

/** What each typed ticket number is, and whether it can be reported. */
export async function checkLateReport(tenantId: string, numbers: ReadonlyArray<string>, timeZone: string): Promise<LateReportRow[]> {
  const { rows, reported } = await loadLoans(tenantId, numbers)
  const byNumber = new Map(rows.map((l) => [l.ticket_number, l]))
  return numbers.map((n) => {
    const l = byNumber.get(n) ?? null
    return {
      ticketNumber: n,
      state: lateReportState(l ? { legacy_ref: l.legacy_ref, status: l.status, hasIntakeRow: reported.has(l.id) } : null),
      loanId: l?.id ?? null,
      writtenAt: l ? shopDateTime(l.created_at, timeZone).slice(0, 16).replace('T', ' ') : null,
      status: l?.status ?? null,
      principal: l ? snapshotNumber(l.principal) : null,
      customerName: l?.customer ? `${l.customer.last_name}, ${l.customer.first_name}` : null,
    }
  })
}

/**
 * Write the police intake row of every ticket that is still 'ready'
 * (checked again here). Returns the new compliance_log ids by ticket number.
 * The unique index uq_compliance_log_pawn_intake (patches/0190) refuses a
 * second row for a ticket, so a double press can never report it twice.
 */
export async function writeLateReports(tenantId: string, numbers: ReadonlyArray<string>): Promise<Map<string, string>> {
  const admin = createAdminClient()
  const { rows, reported } = await loadLoans(tenantId, numbers)
  const ready = rows.filter(
    (l) => lateReportState({ legacy_ref: l.legacy_ref, status: l.status, hasIntakeRow: reported.has(l.id) }) === 'ready',
  )
  const out = new Map<string, string>()
  for (const l of ready) {
    const [{ data: customer, error: cErr }, { data: items, error: itErr }] = await Promise.all([
      admin.from('customers').select(PLEDGOR_SNAPSHOT_COLUMNS).eq('tenant_id', tenantId).eq('id', l.customer_id).maybeSingle(),
      admin
        .from('loan_collateral_items')
        .select('*')
        .eq('tenant_id', tenantId)
        .eq('loan_id', l.id)
        .is('deleted_at', null)
        .order('position', { ascending: true }),
    ])
    if (cErr || itErr) throw new Error(`late_report_read: ${(cErr ?? itErr)!.message}`)
    if (!customer) throw new Error(`late_report_no_customer: ${l.ticket_number}`)

    const itemsSnapshot = (items ?? []).map((it) => ({
      ...collateralSnapshot({
        ...it,
        karat: snapshotNumber(it.karat),
        weight_grams: snapshotNumber(it.weight_grams),
        est_value: snapshotNumber(it.est_value),
      } as unknown as CollateralItemInput),
      photo_path: it.photo_path,
      extra_photo_paths: it.extra_photo_paths,
      position: it.position,
    }))

    const { data: ins, error: insErr } = await admin
      .from('compliance_log')
      .insert({
        tenant_id: tenantId,
        source_table: 'loans',
        source_id: l.id,
        event_type: 'pawn_intake',
        // The day the ticket was written — LeadsOnline files it on that day.
        occurred_at: l.created_at,
        customer_snapshot: pledgorSnapshot(customer as unknown as PledgorSnapshotSource, null) as NonNullable<Json>,
        items_snapshot: itemsSnapshot as unknown as NonNullable<Json>,
        amount: snapshotNumber(l.principal) ?? 0,
        reference_number: l.ticket_number,
        redeem_by: addDaysIso(l.issue_date, l.term_days),
        clerk: importedClerk(l.notes),
      })
      .select('id')
      .single()
    if (insErr) {
      // 23505 = another press already wrote it (patches/0190): not ours to send.
      if (insErr.code === '23505') continue
      throw new Error(`late_report_write: ${insErr.message}`)
    }
    out.set(l.ticket_number, ins.id)
  }
  return out
}
