/**
 * Customer-record retention rules per CLAUDE.md Rule 13.
 *
 * A customer record may not be deleted while:
 *   - any loan is still open, OR
 *   - the jurisdiction's record-retention window after the most recent
 *     closed (redeemed / forfeited) loan has not expired, OR
 *   - the same window after the most recent buy-outright has not expired
 *     (the pawnbroker transaction form covers purchases too), OR
 *   - any repair ticket is in flight, OR
 *   - any layaway is active.
 *
 * The retention period comes from jurisdictions.record_retention_years
 * (patches/0048; FL = 3 years, Fla. Stat. § 539.001(12)(c)). Tenants with
 * no jurisdiction on file have no statutory window — only the open-work
 * checks apply.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { todayInTimezone, type EffectiveRules } from '@/lib/jurisdictions/rules'

export type DeleteBlockReason =
  | 'active_loan'
  | 'pawn_retention_window'
  | 'buy_retention_window'
  | 'active_repair'
  | 'active_layaway'
  // Money the shop still owes this person. Deleting the record would erase
  // the debt (patches/0053-0054).
  | 'unspent_store_credit'
  | 'open_consignment'
  // One of the reads behind this answer failed. "Could not look" must never
  // read as "nothing there": the delete (and the last ID scan) waits.
  | 'check_failed'

export type CanDeleteCustomerResult =
  | { canDelete: true }
  | {
      canDelete: false
      reasons: ReadonlyArray<DeleteBlockReason>
      /** ISO date the LATEST retention window expires (the record can be
       *  deleted after this). Null when every reason is open-ended (e.g. an
       *  active loan). */
      blockedUntil: string | null
    }

// ── Customer documents (ID scans, signatures) ───────────────────────────────

/**
 * The delete-block reasons that put a hold on a customer's ID scan and
 * signature: an open loan, or a pawn / buy still inside the jurisdiction's
 * record-retention window. (Repairs, layaways, store credit and consignment
 * block deleting the CUSTOMER but have no ID-retention requirement.)
 */
const DOCUMENT_HOLD_REASONS: ReadonlyArray<DeleteBlockReason> = [
  'active_loan',
  'pawn_retention_window',
  'buy_retention_window',
  'check_failed',
]

export type DocumentDeleteDecision =
  | { allow: true }
  | { allow: false; error: string }

/**
 * May one customer document (ID scan / signature) be removed from view?
 *
 * Rule 13: the shop must keep ID on file while a loan is active and through
 * the retention period after it. So while a hold is running, the LAST live
 * document of a kind cannot be deleted — but a replaced one can (upload the
 * better scan, then remove the blurry one). The stored file itself is never
 * destroyed by this path; the caller only soft-deletes the row.
 *
 * Pure: takes the customer-level gate result so it can be unit-tested.
 * The error string has the same shape deleteCustomerAction returns
 * ("delete_blocked:<reasons>:<until>") so the UI translates both the same way.
 */
export function decideDocumentDelete(args: {
  gate: CanDeleteCustomerResult
  /** Live (not soft-deleted) documents of the same kind, EXCLUDING this one. */
  otherLiveSameKind: number
}): DocumentDeleteDecision {
  if (args.gate.canDelete) return { allow: true }
  const held = args.gate.reasons.filter((r) => DOCUMENT_HOLD_REASONS.includes(r))
  if (held.length === 0) return { allow: true }
  if (args.otherLiveSameKind > 0) return { allow: true }
  return {
    allow: false,
    error: `delete_blocked:${held.join(',')}:${args.gate.blockedUntil ?? ''}`,
  }
}

function addYearsIso(ts: string, years: number): string {
  const d = new Date(ts)
  d.setUTCFullYear(d.getUTCFullYear() + years)
  return d.toISOString().slice(0, 10)
}

/**
 * This customer's id plus the id of every record merged into it, however
 * many merges deep (A merged into B, B later merged into this one — the
 * merge never re-points A). A merged-away record keeps its OWN id on the
 * police rows it made (compliance_log is write-once), so its buys count as
 * this customer's. `loadMergedInto` answers the ids merged directly into
 * the ids it is given, and throws when it cannot read.
 */
export async function customerIdsWithMerged(
  customerId: string,
  loadMergedInto: (ids: string[]) => Promise<string[]>,
): Promise<string[]> {
  const all = [customerId]
  const seen = new Set(all)
  let frontier = [customerId]
  while (frontier.length > 0) {
    const next = [...new Set(await loadMergedInto(frontier))].filter((id) => !seen.has(id))
    for (const id of next) {
      seen.add(id)
      all.push(id)
    }
    frontier = next
  }
  return all
}

/**
 * Determine whether a customer record may be deleted today. Pure reads
 * against tenant-scoped tables; the caller has already gated by role.
 * A read that fails blocks the delete (`check_failed`) — never "nothing
 * found".
 */
export async function canDeleteCustomer(args: {
  supabase: SupabaseClient<Database>
  customerId: string
  tenantId: string
  rules: EffectiveRules
}): Promise<CanDeleteCustomerResult> {
  const { supabase, customerId, tenantId, rules } = args
  // The shop's today, not the UTC date (rule 18).
  const today = todayInTimezone(rules.timezone)
  const years = rules.retentionYears
  const checkFailed: CanDeleteCustomerResult = {
    canDelete: false,
    reasons: ['check_failed'],
    blockedUntil: null,
  }
  const reasons: DeleteBlockReason[] = []
  let blockedUntil: string | null = null
  const extend = (iso: string) => {
    blockedUntil = blockedUntil != null && blockedUntil > iso ? blockedUntil : iso
  }

  // Buys written under a record later merged into this one still carry
  // that record's id in their snapshot.
  let snapshotIds: string[]
  try {
    snapshotIds = await customerIdsWithMerged(customerId, async (ids) => {
      const { data, error } = await supabase
        .from('customers')
        .select('id')
        .eq('tenant_id', tenantId)
        .in('merged_into_id', ids)
      if (error) throw new Error(error.message)
      return (data ?? []).map((c) => c.id)
    })
  } catch (e) {
    console.error('[retention] merged-records read failed', customerId, e)
    return checkFailed
  }

  const [
    openLoans,
    closedLoan,
    lastBuy,
    openRepairs,
    openLayaways,
    creditRow,
    consignorRows,
  ] = await Promise.all([
      supabase
        .from('loans')
        .select('id')
        .eq('customer_id', customerId)
        .eq('tenant_id', tenantId)
        .is('deleted_at', null)
        .in('status', ['active', 'extended', 'partial_paid'])
        .limit(1),
      supabase
        .from('loans')
        .select('updated_at')
        .eq('customer_id', customerId)
        .eq('tenant_id', tenantId)
        .is('deleted_at', null)
        .in('status', ['redeemed', 'forfeited'])
        .order('updated_at', { ascending: false })
        .limit(1),
      supabase
        .from('compliance_log')
        .select('occurred_at')
        .eq('tenant_id', tenantId)
        .eq('event_type', 'buy_outright')
        .in('customer_snapshot->>id', snapshotIds)
        .order('occurred_at', { ascending: false })
        .limit(1),
      supabase
        .from('repair_tickets')
        .select('id')
        .eq('customer_id', customerId)
        .eq('tenant_id', tenantId)
        .is('deleted_at', null)
        .not('status', 'in', '("picked_up","abandoned","voided")')
        .limit(1),
      supabase
        .from('layaways')
        .select('id')
        .eq('customer_id', customerId)
        .eq('tenant_id', tenantId)
        .is('deleted_at', null)
        .eq('status', 'active')
        .limit(1),
      supabase
        .from('customers')
        .select('store_credit_balance')
        .eq('id', customerId)
        .eq('tenant_id', tenantId)
        .maybeSingle(),
      supabase
        .from('consignors')
        .select('id')
        .eq('customer_id', customerId)
        .eq('tenant_id', tenantId)
        .is('deleted_at', null),
    ])

  const failed = [
    openLoans,
    closedLoan,
    lastBuy,
    openRepairs,
    openLayaways,
    creditRow,
    consignorRows,
  ].find((r) => r.error)
  if (failed?.error) {
    console.error('[retention] delete-gate read failed', customerId, failed.error.message)
    return checkFailed
  }

  if ((openLoans.data ?? []).length > 0) reasons.push('active_loan')

  if (years != null) {
    const closedAt = closedLoan.data?.[0]?.updated_at
    if (closedAt) {
      const until = addYearsIso(closedAt, years)
      if (until > today) {
        reasons.push('pawn_retention_window')
        extend(until)
      }
    }
    const boughtAt = lastBuy.data?.[0]?.occurred_at
    if (boughtAt) {
      const until = addYearsIso(boughtAt, years)
      if (until > today) {
        reasons.push('buy_retention_window')
        extend(until)
      }
    }
  }

  if ((openRepairs.data ?? []).length > 0) reasons.push('active_repair')
  if ((openLayaways.data ?? []).length > 0) reasons.push('active_layaway')

  // Unspent store credit is money the shop holds for this person. Deleting
  // the record would make the liability disappear, so the balance has to be
  // spent or written off first.
  if (Number(creditRow.data?.store_credit_balance ?? 0) > 0) {
    reasons.push('unspent_store_credit')
  }

  // Same for consignment: goods on the floor or an unsettled balance both
  // mean an open account with this person.
  const consignorIds = (consignorRows.data ?? []).map((c) => c.id)
  if (consignorIds.length > 0) {
    const [
      { data: floorItems, error: floorError },
      { data: openPayables, error: payablesError },
    ] = await Promise.all([
      supabase
        .from('inventory_items')
        .select('id')
        .eq('tenant_id', tenantId)
        .in('consignor_id', consignorIds)
        .in('status', ['available', 'held'])
        .is('deleted_at', null)
        .limit(1),
      supabase
        .from('consignment_payables')
        .select('id')
        .eq('tenant_id', tenantId)
        .in('consignor_id', consignorIds)
        .eq('status', 'open')
        .limit(1),
    ])
    if (floorError || payablesError) {
      console.error(
        '[retention] consignment read failed',
        customerId,
        (floorError ?? payablesError)?.message,
      )
      return checkFailed
    }
    if ((floorItems ?? []).length > 0 || (openPayables ?? []).length > 0) {
      reasons.push('open_consignment')
    }
  }

  if (reasons.length === 0) return { canDelete: true }
  return { canDelete: false, reasons, blockedUntil }
}
