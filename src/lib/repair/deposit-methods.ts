/**
 * The ways a repair deposit is paid at the counter — the same four as the
 * ticket page's "Collect deposit". Pure: the New repair form, its draft and
 * the server action all read this list.
 */
export const REPAIR_DEPOSIT_METHODS = ['cash', 'card', 'check', 'other'] as const
export type RepairDepositMethod = (typeof REPAIR_DEPOSIT_METHODS)[number]

export function depositMethodOf(v: unknown): RepairDepositMethod {
  return REPAIR_DEPOSIT_METHODS.includes(v as RepairDepositMethod) ? (v as RepairDepositMethod) : 'cash'
}

/**
 * The Deposit box of New repair ticket as the server reads it.
 *   none     — empty or 0: no deposit
 *   invalid  — not an amount in dollars and cents above 0
 *   over     — more than the items total (only when every item is priced)
 */
export function readIntakeDeposit(
  raw: unknown,
  quoteTotal: number | null,
): { kind: 'none' } | { kind: 'invalid' } | { kind: 'over' } | { kind: 'deposit'; amount: number } {
  const text = typeof raw === 'string' ? raw.trim() : ''
  if (text === '') return { kind: 'none' }
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(text)) return { kind: 'invalid' }
  const amount = Number(text)
  if (amount === 0) return { kind: 'none' }
  if (quoteTotal != null && Math.round(amount * 100) > Math.round(quoteTotal * 100)) return { kind: 'over' }
  return { kind: 'deposit', amount }
}
