import 'server-only'

import { createAdminClient } from '@/lib/supabase/admin'

/**
 * Per-transaction stop for AUTOMATIC messages (patches/0142). While a pawn
 * ticket, repair ticket or layaway has an open hold, no automatic message
 * about it goes out (reminders, ready notices, lifecycle). A clerk can still
 * send one by hand. Written only by `auto_message_hold_set()`.
 */

import type { HoldKind, HoldTarget } from './holds-kind'
export type { HoldKind, HoldTarget } from './holds-kind'

export type OpenHold = {
  id: string
  reason: string | null
  held_by: string | null
  held_at: string
}

/** The message_log / auto_message_holds column for each kind. */
export const HOLD_COLUMN: Record<HoldKind, 'loan_id' | 'repair_ticket_id' | 'layaway_id'> = {
  loan: 'loan_id',
  repair: 'repair_ticket_id',
  layaway: 'layaway_id',
}

/** The transaction a message is about, if any (dispatch's `related`). */
export function holdTargetOf(related?: {
  loanId?: string | null
  repairTicketId?: string | null
  layawayId?: string | null
}): HoldTarget | null {
  if (related?.loanId) return { kind: 'loan', id: related.loanId }
  if (related?.repairTicketId) return { kind: 'repair', id: related.repairTicketId }
  if (related?.layawayId) return { kind: 'layaway', id: related.layawayId }
  return null
}

/**
 * Is this pawn ticket an IMPORTED one (loans.legacy_ref, rule 22) whose
 * shop still holds automatic messages about imported tickets
 * (settings.hold_imported_loan_messages, patches/0182 — on until cutover)?
 * A failed read throws: an automatic message is never sent on a guess.
 */
export async function importedLoanHeld(tenantId: string, loanId: string): Promise<boolean> {
  const admin = createAdminClient()
  const { data: loan, error } = await admin
    .from('loans')
    .select('legacy_ref')
    .eq('id', loanId)
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (error) throw new Error(`loans: ${error.message}`)
  if (!loan?.legacy_ref) return false
  const { data: settings, error: settingsError } = await admin
    .from('settings')
    .select('hold_imported_loan_messages')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (settingsError) throw new Error(`settings: ${settingsError.message}`)
  // No settings row = the column's default (held).
  return settings?.hold_imported_loan_messages !== false
}

export async function loadOpenHold(tenantId: string, target: HoldTarget): Promise<OpenHold | null> {
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('auto_message_holds')
    .select('id, reason, held_by, held_at')
    .eq('tenant_id', tenantId)
    .eq(HOLD_COLUMN[target.kind], target.id)
    .is('released_at', null)
    .maybeSingle()
  if (error) throw new Error(`auto_message_holds: ${error.message}`)
  return data ?? null
}
