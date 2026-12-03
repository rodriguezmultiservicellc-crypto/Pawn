import type { Dictionary } from '@/lib/i18n/en'
import type { LoanStatus } from '@/types/database-aliases'

/** A pawn ticket's status as staff read it (ticket page, LeadsOnline late report). */
export function loanStatusLabel(s: LoanStatus, t: Dictionary): string {
  switch (s) {
    case 'active':
      return t.pawn.statusActive
    case 'extended':
      return t.pawn.statusExtended
    case 'partial_paid':
      return t.pawn.statusPartialPaid
    case 'redeemed':
      return t.pawn.statusRedeemed
    case 'forfeited':
      return t.pawn.statusForfeited
    case 'voided':
      return t.pawn.statusVoided
  }
}
