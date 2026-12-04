/**
 * A payment made of several tenders (Eddy, 2026-12-04: split payments on New
 * sale, layaway payments, repair pickup). Pure, whole cents.
 *
 * The clerk adds tenders until nothing is owed:
 *   - a non-cash tender (card machine, check, Zelle…) is booked for exactly
 *     what was typed and may never be more than what is owed: no change is
 *     ever given on money that is not cash;
 *   - cash is what the customer HANDED over: it is booked only up to what the
 *     other tenders leave owed, and the rest is CHANGE (counter information,
 *     never stored — rule 47's cash-change rule);
 *   - the card READER, when used, takes whatever is still owed, last, after
 *     every other tender is booked (its charge is the remainder exactly).
 *
 * The same plan is computed on the screen and again on the server; the
 * server books only `lines[].applied`.
 */

export type SplitMethod = 'cash' | 'card' | 'check' | 'transfer' | 'other'

export type SplitTenderInput = {
  method: SplitMethod
  /** The shop's payment type (Zelle…), or null for plain cash / card. */
  typeId: string | null
  /** Dollars: cash = handed over; anything else = what it pays. */
  amount: number
  reference: string | null
}

export type SplitLine = SplitTenderInput & {
  /** Dollars booked for this tender. */
  applied: number
}

export type SplitPlan =
  | {
      ok: true
      lines: SplitLine[]
      /** Booked by the tenders above. */
      paid: number
      /** Still owed: 0, or what the card reader takes. */
      remaining: number
      /** Cash handed back. */
      change: number
    }
  | { ok: false; error: 'bad_amount' | 'over_due' | 'nothing' }

const toCents = (n: number) => Math.round(n * 100)
const toDollars = (c: number) => c / 100

export function planSplit(due: number, tenders: ReadonlyArray<SplitTenderInput>): SplitPlan {
  const dueC = toCents(due)
  if (!Number.isFinite(due) || dueC <= 0) return { ok: false, error: 'nothing' }
  for (const t of tenders) {
    if (!Number.isFinite(t.amount) || toCents(t.amount) <= 0 || Math.abs(t.amount * 100 - toCents(t.amount)) > 1e-6) {
      return { ok: false, error: 'bad_amount' }
    }
  }
  const nonCashC = tenders.filter((t) => t.method !== 'cash').reduce((a, t) => a + toCents(t.amount), 0)
  if (nonCashC > dueC) return { ok: false, error: 'over_due' }

  // Cash covers what the other tenders leave, in the order it was given.
  let cashRoomC = dueC - nonCashC
  let cashGivenC = 0
  const lines: SplitLine[] = tenders.map((t) => {
    const c = toCents(t.amount)
    if (t.method !== 'cash') return { ...t, applied: toDollars(c) }
    cashGivenC += c
    const applied = Math.min(c, cashRoomC)
    cashRoomC -= applied
    return { ...t, applied: toDollars(applied) }
  })
  const paidC = lines.reduce((a, l) => a + toCents(l.applied), 0)
  const cashAppliedC = lines.filter((l) => l.method === 'cash').reduce((a, l) => a + toCents(l.applied), 0)
  return {
    ok: true,
    // A cash tender that covers nothing (the rest was already paid) is all
    // change: it is not booked.
    lines: lines.filter((l) => l.applied > 0),
    paid: toDollars(paidC),
    remaining: toDollars(dueC - paidC),
    change: toDollars(cashGivenC - cashAppliedC),
  }
}
