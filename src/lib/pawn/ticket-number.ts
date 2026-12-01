/**
 * A ticket number as the database prints it: the prefix and six digits
 * (loans_assign_ticket_number → PT-, the compliance_log buy trigger → BT-,
 * both LPAD(…, 6)). Six digits is also the ceiling the shop may set
 * (ticket_counter_set_next, patches/0162).
 */
export const TICKET_PREFIX = { loan_ticket: 'PT', buy_ticket: 'BT' } as const
export type TicketCounter = keyof typeof TICKET_PREFIX
export const TICKET_NUMBER_MAX = 999999

export function formatTicketNumber(counter: TicketCounter, n: number): string {
  return `${TICKET_PREFIX[counter]}-${String(n).padStart(6, '0')}`
}

/** Who sets where the numbers continue: the same people who set the loan rates. */
export const TICKET_NUMBER_ROLES = ['owner', 'chain_admin', 'manager'] as const
