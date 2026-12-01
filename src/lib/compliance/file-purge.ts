// src/lib/compliance/file-purge.ts
//
// When a DELETED customer's ID files may leave storage (patches/0160;
// CLAUDE.md rule 13). Pure.
//
// The later of:
//   - PURGE_GRACE_DAYS after the delete (a wrong delete can still be
//     restored with its files), and
//   - the jurisdiction's record-retention years after their last pawn or
//     buy (FL: 3 years, Fla. Stat. § 539.001(12)(c)).
// Never while they have an open loan, never for a merged customer (the
// customer they were merged into may still point at those files), never
// twice.

export const PURGE_GRACE_DAYS = 30

export type PurgeCandidate = {
  /** ISO timestamp of the delete. */
  deletedAt: string
  mergedIntoId: string | null
  filesPurgedAt: string | null
  hasOpenLoan: boolean
  /** ISO timestamp of their last pawn / buy (closing a loan counts), or null. */
  lastTransactionAt: string | null
}

export type PurgeVerdict =
  | { purge: false; reason: 'merged' | 'already_purged' | 'open_loan' | 'no_retention_rule' }
  | { purge: boolean; on: string }

const addDays = (date: string, days: number) => {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

const addYears = (date: string, years: number) => {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCFullYear(d.getUTCFullYear() + years)
  return d.toISOString().slice(0, 10)
}

/**
 * `on` = the first shop day the files may go; `purge` = that day has come.
 * Dates compare as YYYY-MM-DD in the shop's timezone (`today`); a
 * timestamp's own date is close enough for a window counted in years.
 */
export function filePurgeVerdict(
  c: PurgeCandidate,
  /** null = the shop has no state on file: no known period, so never purge. */
  retentionYears: number | null,
  today: string,
): PurgeVerdict {
  if (retentionYears == null) return { purge: false, reason: 'no_retention_rule' }
  if (c.mergedIntoId) return { purge: false, reason: 'merged' }
  if (c.filesPurgedAt) return { purge: false, reason: 'already_purged' }
  if (c.hasOpenLoan) return { purge: false, reason: 'open_loan' }
  const afterGrace = addDays(c.deletedAt.slice(0, 10), PURGE_GRACE_DAYS)
  const afterRetention = c.lastTransactionAt
    ? addYears(c.lastTransactionAt.slice(0, 10), retentionYears)
    : afterGrace
  const on = afterGrace > afterRetention ? afterGrace : afterRetention
  return { purge: today >= on, on }
}
