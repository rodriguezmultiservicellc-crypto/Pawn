import { describe, expect, it } from 'vitest'
import { filePurgeVerdict, type PurgeCandidate } from './file-purge'

const base: PurgeCandidate = {
  deletedAt: '2026-11-01T15:00:00Z',
  mergedIntoId: null,
  filesPurgedAt: null,
  hasOpenLoan: false,
  lastTransactionAt: null,
}

describe('filePurgeVerdict', () => {
  it('a customer with no transactions waits 30 days after the delete', () => {
    expect(filePurgeVerdict(base, 3, '2026-11-30')).toEqual({ purge: false, on: '2026-12-01' })
    expect(filePurgeVerdict(base, 3, '2026-12-01')).toEqual({ purge: true, on: '2026-12-01' })
  })

  it('waits out the retention years after the last pawn or buy', () => {
    const c = { ...base, lastTransactionAt: '2025-06-10T18:00:00Z' }
    expect(filePurgeVerdict(c, 3, '2026-12-01')).toEqual({ purge: false, on: '2028-06-10' })
    expect(filePurgeVerdict(c, 3, '2028-06-10')).toEqual({ purge: true, on: '2028-06-10' })
  })

  it('the grace period wins when retention ended long ago', () => {
    const c = { ...base, lastTransactionAt: '2015-01-01T00:00:00Z' }
    expect(filePurgeVerdict(c, 3, '2026-11-15')).toEqual({ purge: false, on: '2026-12-01' })
  })

  it('never purges where the shop has no state on file', () => {
    expect(filePurgeVerdict(base, null, '2030-01-01')).toEqual({ purge: false, reason: 'no_retention_rule' })
  })

  it('never purges a merged customer, an open loan, or twice', () => {
    expect(filePurgeVerdict({ ...base, mergedIntoId: 'w' }, 3, '2030-01-01')).toEqual({ purge: false, reason: 'merged' })
    expect(filePurgeVerdict({ ...base, hasOpenLoan: true }, 3, '2030-01-01')).toEqual({ purge: false, reason: 'open_loan' })
    expect(filePurgeVerdict({ ...base, filesPurgedAt: '2027-01-01' }, 3, '2030-01-01')).toEqual({
      purge: false,
      reason: 'already_purged',
    })
  })
})
